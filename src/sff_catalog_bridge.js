'use strict';
/* SFF palette-catalog adapter bridge. clientScript() -> webview installer source
   (inject after the tabClient declaration); dispatch() -> host-side request handler. */

/* ---------------------------------- webview ---------------------------------- */

function installSffCatalog(vscode, model, mount, panel=document.getElementById('paletteCatalogPanel')) {
  let root = panel && panel.querySelector('#ikmCatalogTab');
  if (!root) return function () {};
  root.hidden=true;
  let notice = panel.querySelector('#sffCatalogNotice');
  let cur = snap();
  let view = null, owner = null, inflight = null, shown = false, seq = 0;
  let loadedRev = null, hintRev = null, floatId=null, restoring=false;
  globalThis.ikmFloatVisibleCatalog=()=>{
    if(!shown||!view||!root.getClientRects().length)return false;
    const id=ask({type:'floatCatalog',view:view.snapshot()});
    if(id)floatId=id;
    return true;
  };

  function snap() {
    return { bg: model.bindingGeneration, fp: (model && model.sourceFingerprint) || '' };
  }
  function say(t) { if (notice) notice.textContent = t || ''; }
  function ask(request) {
    if (inflight) { if(request && view)view.status('Wait for the current palette request.',true);return; }
    let id = ++seq;
    inflight = { id };
    say(request ? 'Updating palette preview…' : 'Loading palette catalog…');
    vscode.postMessage({
      type: 'sffCatalogRequest', bindingGeneration: cur.bg,
      sourceFingerprint: cur.fp, requestId: id, request: request || null
    });
    return id;
  }

  function pump() {
    if (hintRev == null || inflight) return;
    if (!shown || loadedRev == null || hintRev <= loadedRev) { hintRev = null; return; }
    hintRev = null;
    ask(null);
  }


  window.addEventListener('message', function (ev) {
    let m = ev && ev.data;
    if (!m) return;
    const workshop=panel.classList.contains('ikm-catalog-content');
    if(workshop && m.type==='paletteAssignmentRebind' && Number.isSafeInteger(m.binding) && m.binding>cur.bg){
      model.bindingGeneration=m.binding;
      cur=snap();inflight=null;owner=null;loadedRev=hintRev=null;
      if(view)view.hide();
      if(shown)ask(null);
      return;
    }
    if (m.type === 'paletteWorkspaceSession') {
      let rev = m.session && m.session.revision;
      if (typeof rev !== 'number') return;
      if (!shown || (loadedRev != null && rev <= loadedRev)) return;
      if (hintRev == null || rev > hintRev) hintRev = rev;
      pump();
      return;
    }
    if(m.type==='catalogDockRestore'){
      if(!view||floatId==null||m.requestId!==floatId||m.sourceFingerprint!==snap().fp||m.bindingGeneration!==snap().bg)return;
      floatId=null;
      if(m.catalog?.sourceHash!==m.sourceFingerprint)return;
      view.update(m.catalog,owner);
      loadedRev=m.catalog.sessionRevision;
      // Showing the inspector also persists layout. Use the guarded return model
      // instead of racing an extra read against that pending layout update.
      restoring=true;
      try {
      if(workshop)panel.dispatchEvent(new Event('catalogReturn'));
      else {
        const button=document.querySelector('.sff-inspector-organizer button[aria-controls="paletteCatalogPanel"]');
        if(button&&!button.getClientRects().length&&!document.getElementById('sffInspectorSection')?.getClientRects().length)
          globalThis.ikemenToggleSffInspector?.();
        button?.click();
      }
      } finally { restoring=false; }
      view.restore(m.view,true);
      say('Returned from Palette Browser.');
      return;
    }
    if (m.type !== 'sffCatalogReply') return;
    let live = snap();
    if (m.bindingGeneration !== live.bg || m.sourceFingerprint !== live.fp) return;
    if (live.bg !== cur.bg || live.fp !== cur.fp) return;
    if (!inflight || m.requestId !== inflight.id) return;

    inflight = null;
    if(m.requestId===floatId){
      if(m.error)floatId=null;
      else if(m.catalog) m.ownerKey=owner;
      else {say(m.note);return;}
    }
    if(workshop&&m.archiveChanged&&m.archiveFingerprint){
      model.sourceFingerprint=m.archiveFingerprint;
      cur=snap();loadedRev=hintRev=null;
      if(shown)ask(null);
      return;
    }
    if (m.error) {
      say(String(m.error));
      if (view) view.status(String(m.error), true);
      pump();
      return;
    }
    let key = typeof m.ownerKey === 'string' ? m.ownerKey : '';
    if (m.catalog && key) {
      if (view && owner!==null && owner !== key) { view.hide();say('The owner changed. Refresh the viewer.');return; }
      if (!view) { root.hidden=!shown;view = mount(root, vscode, key, m.catalog, ask); owner = key; }
      else {view.update(m.catalog,key);owner=key;}
      let r = typeof m.catalog.sessionRevision === 'number' ? m.catalog.sessionRevision : m.sessionRevision;
      if (typeof r === 'number') loadedRev = r;
      say(m.note ? String(m.note) : '');
      if (shown) view.show();else view.hide();
    }
    pump();

  });

  return function (active) {
    if (!active) { shown = false; hintRev = null; if (view) view.hide(); return; }
    shown = true;
    if (view && owner!==null) view.show();
    if(restoring)return;
    ask(null);
  };
}

function clientScript() { return '(' + installSffCatalog.toString() + ')'; }

/* ----------------------------------- host ------------------------------------ */

const selections = new Set(['selectPalette','associatedSpriteSelect','paletteSpriteMode']);
const actions = new Set(['catalogDropFiles','savePaletteMetadata','focusTool','deleteUnusedPalettes']);

async function dispatch(message,{filename,ownerKey,assertCurrent,post,extra}) {
  const {bindingGeneration,sourceFingerprint,requestId,request}=message;
  if(message.type!=='sffCatalogRequest'||!Number.isSafeInteger(requestId)||requestId<1)return;
  const reply={type:'sffCatalogReply',bindingGeneration,sourceFingerprint,requestId,ownerKey};
  const binding={bindingGeneration,sourceFingerprint};
  try {
    const host=require('./palette_catalog_host').createCatalogHost({filename,assertCurrent});
    if(request===null) reply.catalog=host.read(binding);
    else if(selections.has(request?.type)) reply.catalog=host.select({...binding,request});
    else if(actions.has(request?.type)&&extra){
      if(assertCurrent(binding)===false)throw Error('The catalog owner changed.');
      reply.note=await extra(request);
      reply.catalog=host.read(binding);
    } else throw Error('This action is unavailable in the current catalog.');
  } catch(e){reply.error=String(e.message||e)}
  return post(reply);
}
module.exports={clientScript,dispatch};
