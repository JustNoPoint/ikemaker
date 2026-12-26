'use strict';
// palette_source_bridge.js — Palette Workshop source-picker bridge (host + webview client).
const { randomUUID } = require('crypto');
const path = require('path');
const { prepareSource } = require('./palette_source_host');

const active = new WeakMap(); // owner -> entry (exact panel identity)

const norm = (p) => {
  const r = path.resolve(String(p));
  return process.platform === 'win32' ? r.toLowerCase() : r;
};

// ---------- client ----------

// Serialized verbatim into the webview script; `vscode` is already in scope there.
// Self-contained: no closure references, no eval, no dynamic code.
function installClient(markup, mountSourcePicker, createSourceSelection) {
  if (window.__paletteSourceBridgeInstalled) return;
  window.__paletteSourceBridgeInstalled = true;
  var styleNonce = document.currentScript?.nonce;
  var session = null;
  function closeSession() {
    if (!session) return;
    var s = session;
    session = null;
    s.dispose();
  }
  window.addEventListener('message', function (event) {
    var msg = event.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'paletteSourceClose') {
      if (session && (!msg.token || msg.token === session.token)) closeSession();
      return;
    }
    if (msg.type !== 'paletteSourceChoose' || typeof msg.token !== 'string') return;
    var container = document.getElementById('sections');
    if (!container) {
      vscode.postMessage({ type: 'paletteSourceReply', token: msg.token, answer: null });
      return;
    }
    closeSession();
    var token = msg.token;
    var model = msg.model;
    var prevFocus = document.activeElement;
    var prevInert = container.hasAttribute('inert');
    var prevScroll = { top: container.scrollTop, left: container.scrollLeft, x: window.scrollX, y: window.scrollY };
    // Keep live nodes mounted. Overlay only the work area below the header.
    var overflow=document.documentElement.style.overflow;
    document.documentElement.style.overflow='hidden';
    window.scrollTo(0,0);
    container.inert = true;
    var hostEl = document.createElement('div');
    hostEl.id='paletteSourcePickerHost';
    hostEl.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:10000;background:#202020;';
    document.body.appendChild(hostEl);
    function position(){
      var top = Math.max(0,container.getBoundingClientRect().top);
      hostEl.style.top = Math.min(top,Math.max(0,window.innerHeight-300))+'px';
    }
    position();
    window.addEventListener('resize',position);
    var root = hostEl.attachShadow({ mode: 'open' });
    const fragment = document.createElement('template');
    fragment.innerHTML = markup;
    if (styleNonce) fragment.content.querySelectorAll('style').forEach(style=>{style.nonce=styleNonce;});
    root.appendChild(fragment.content); // static markup only; model data never interpolated into HTML
    var done = false;
    function restore() {
      if (done) return;
      done = true;
      window.removeEventListener('keydown', outsideGuard, true);
      hostEl.remove();
      window.removeEventListener('resize',position);
      document.documentElement.style.overflow=overflow;
      container.inert = prevInert;
      container.scrollTop = prevScroll.top;
      container.scrollLeft = prevScroll.left;
      window.scrollTo(prevScroll.x, prevScroll.y);
      if (prevFocus && prevFocus.isConnected && typeof prevFocus.focus === 'function') {
        try { prevFocus.focus({ preventScroll: true }); } catch (e) {}
      }
    }
    function finish(answer) {
      if (done) return;
      restore();
      if (session && session.token === token) session = null;
      vscode.postMessage({ type: 'paletteSourceReply', token: token, answer: answer == null ? null : answer });
    }
    // Bubble-phase stop at the host: picker handlers inside the shadow tree already ran,
    // underlying document/window shortcut handlers never see picker keys.
    function stopAtHost(e) { e.stopPropagation(); }
    hostEl.addEventListener('keydown', stopAtHost);
    hostEl.addEventListener('keyup', stopAtHost);
    hostEl.addEventListener('keypress', stopAtHost);
    function outsideGuard(e) {
      if (e.composedPath().includes(hostEl)) return;
      if (e.key === 'Escape') {e.preventDefault(); finish(null);}
    }
    window.addEventListener('keydown', outsideGuard, true);
    session = { token: token, dispose: restore };
    try {
      mountSourcePicker(root, model, createSourceSelection(), finish);
    } catch (err) {
      finish(null);
      return;
    }
    if (!root.activeElement) {
      var target = root.querySelector('[autofocus]') ||
        root.querySelector('input,select,textarea,button,[tabindex]:not([tabindex="-1"])');
      if (target && typeof target.focus === 'function') target.focus({ preventScroll: true });
      else { hostEl.tabIndex = -1; hostEl.focus({ preventScroll: true }); }
    }
  });
}

function clientScript() {
  const markup = require('./palette_source_markup');
  const { mountSourcePicker } = require('./palette_source_picker');
  const { createSourceSelection } = require('./palette_source_selection');
  const safeMarkup = JSON.stringify(markup).replace(/</g, '\\u003c');
  return '(' + installClient.toString() + ')(' + safeMarkup +
    ',(' + mountSourcePicker.toString() + '),(' + createSourceSelection.toString() + '));';
}

// ---------- host ----------

function seedFromPrior(model, source, prior) {
  if (!model || !Array.isArray(model.rows) || !model.rows.length) return;
  const key = norm(source);
  const receipt = prior.find((r) => r && typeof r.source === 'string' &&
    norm(r.source) === key && typeof r.sourceHash === 'string' && r.sourceHash);
  if (!receipt) return;
  const prefix = receipt.sourceHash + '-';
  if (!model.rows.every((r) => r && typeof r.id === 'string' && r.id.startsWith(prefix))) return;
  const ids = new Set(model.rows.map((r) => r.id));
  if (Array.isArray(receipt.ids)) model.ids = receipt.ids.filter((id) => typeof id === 'string' && ids.has(id));
  if (typeof receipt.mode === 'string') model.mode = receipt.mode;
}


async function choose(owner, post, paths, storageRoot, prior=[]) {
  if (active.has(owner)) throw new Error('Finish the current source selection first.');
  const entry={cancelled:false, post};
  active.set(owner,entry);
  const batch=[];
  const adoption=require('./palette_source_adoption').createAdoption();
  let handedOff=false;
  try {
    for (const source of paths) {
      if (!/\.(gif|psd)$/i.test(source)) {batch.push({source}); continue;}
      const prep=await prepareSource(source,storageRoot);
      const one={source,prep};
      batch.push(one);
      if (entry.cancelled) return null;
      seedFromPrior(prep.model,source,prior);
      entry.token=randomUUID();
      const reply=new Promise(resolve=>{entry.resolve=resolve});
      if (await post({type:'paletteSourceChoose',token:entry.token,model:prep.model})===false)
        throw new Error('Workshop closed before source selection. Reopen the file.');
      one.answer=await reply;
      entry.resolve=null;
      if (!one.answer || entry.cancelled) return null;
    }
    const out={paths:[],receipts:[]};
    for(const one of batch){
      if(entry.cancelled) return null;
      if(!one.prep){out.paths.push(one.source);continue;}
      const result=await one.prep.commit(one.answer,adoption);
      out.paths.push(...result.paths);
      out.receipts.push(result.receipt);
    }
    if(entry.cancelled)return null;
    handedOff=true;
    return {...out,adoption};
  } finally {
    active.delete(owner);
    if(!handedOff)await adoption.releaseExcept();
    await Promise.all(batch.map(one=>one.prep?.discard()));
  }
}

function receive(owner,message){
  const entry=active.get(owner);
  if(entry && !entry.cancelled && message.type==='paletteSourceReply' && message.token===entry.token)
    entry.resolve?.(message.answer);
}

function cancel(owner){
  const entry=active.get(owner);
  if(!entry) return;
  entry.cancelled=true;
  entry.resolve?.(null);
  if(entry.token) Promise.resolve().then(()=>entry.post({type:'paletteSourceClose',token:entry.token})).catch(()=>{});
}

module.exports={clientScript,choose,receive,cancel};
