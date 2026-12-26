'use strict';

const STRIDE = 1_000_000;
const moving = new WeakMap();
const language = new Set(['moveLabDraftComplete','moveLabDraftDiagnose','moveLabDraftHover','moveLabDraftSignature','moveLabDraftCopy','moveLabDraftPaste','moveLabDraftReveal','moveLabDraftCatalog','moveLabDraftCatalogInsert','moveLabDraftNavigate','moveLabDraftNavigateOpen']);
const retainOnDetach = new Set(['liveEdit','moveLabDraftEdit','moveLabDraftView','viewerCodeCheckpoint','viewerCodeView']);
const exact = (obj, fields) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
  Object.keys(obj).length === fields.length && fields.every(field=>Object.hasOwn(obj,field));

function createClientSession({ panel, initialize, dispatch, move }) {
  const seen = new Set();
  let current, serial = 0, adapter, opening = true, pending = 0, disposed = false;
  let idle = Promise.resolve();
  let commands = 0, movingPanel = false;
  panel.onDidDispose(()=>{disposed=true;moving.delete(panel);});
  const post = data => panel.webview.postMessage(data);
  const activate = (focusEditor=false) => post({type:'viewerCodeActivate',moving:movingPanel,
    focusClient:focusEditor&&current?.ready ? current.id : null, focusOnAttach:focusEditor});

  async function attach(id) {
    if (!/^[a-f0-9]{32}$/.test(id) || seen.has(id) || !panel.active || disposed) return false;
    seen.add(id);
    const sequence = ++serial, first = (sequence-1)*STRIDE;
    if (!Number.isSafeInteger(first+STRIDE)) return false;
    const client = current = { id, sequence, first, last:first, ready:false };
    const stillCurrent = () => current===client && !disposed;
    try {
      // Flush operations accepted by the previous page before the attach. Read-only
      // language requests can finish later under their original generation.
      adapter?.invalidateReview();
      await idle;
      if (!stillCurrent()) return false;
      if (!adapter) {
        try { adapter = initialize(); }
        catch (error) { client.sourceError=error.message; }
      }
      const retained = adapter ? await adapter.reattach(sequence,stillCurrent) : null;
      if (!stillCurrent()) return false;
      client.ready=true;
      await post({ type:'viewerCodeAttachment', client:id, generation:sequence,
        requestBase:first, initial:Boolean(adapter&&opening&&!retained?.draft), retained });
      return true;
    } catch (error) {
      if (stillCurrent()) await post({type:'viewerCodeAttachment',client:id,reason:error.message});
      return false;
    }
  }
  const movementStatus = () => {
    if (disposed || !panel.active || !current?.ready || pending || commands || movingPanel || !adapter || adapter.pending()) {
      return { allowed:false,reason:'Wait for the current Text Editor Viewer operation to finish.' };
    }
    return adapter.movementStatus();
  };
  moving.set(panel,movementStatus);

  function receive(packet) {
    if (packet?.type==='viewerCodeAttach' && exact(packet,['type','client']) && typeof packet.client==='string') {
      return attach(packet.client);
    }
    if (disposed || !current?.ready || packet?.type!=='viewerCodeClient' ||
        !exact(packet,['type','client','message']) || packet.client!==current.id) return false;
    const message = packet.message;
    if (!message || typeof message.type!=='string' || Array.isArray(message)) return false;
    const client = current;
    const draftTraffic = message.type.startsWith('moveLabDraft') || message.type.startsWith('live') || message.type==='viewerCodeCheckpoint' ||
      message.type==='viewerCodeView';
    if (draftTraffic && (!adapter||message.generation!==client.sequence)) return false;
    if (Object.hasOwn(message,'requestId')) {
      if (!Number.isSafeInteger(message.requestId) || message.requestId<=client.last ||
          message.requestId>client.first+STRIDE) return false;
      client.last=message.requestId;
    }
    const checkpoint = message.type==='viewerCodeCheckpoint'||message.type==='viewerCodeView';
    if (move && message.type==='viewerCodeMove' && exact(message,['type','action','requestId']) &&
        ['dock','float','return'].includes(message.action)) {
      const report = (reason='') => current===client&&!disposed&&
        post({type:'viewerCodeMoveResult',requestId:message.requestId,reason});
      if (!panel.active) return report('Focus the exact Text Editor Viewer before moving it.');
      if (commands||movingPanel||!adapter||adapter.pending()) {
        return report('Wait for the current Text Editor Viewer operation to finish.');
      }
      movingPanel=true;
      const assertCurrent = (active=true) => {
        if (disposed||current!==client||!client.ready||(active&&!panel.active)||adapter.pending()) {
          throw Error('The active Text Editor Viewer changed. Try moving it again from its own tab.');
        }
        const status=adapter.movementStatus();
        if (!status.allowed) throw Error(status.reason);
      };
      return (async()=>{
        let reason='';
        try {
          await idle;
          assertCurrent();
          await move(message.action,assertCurrent);
        } catch (error) { reason=error.message; }
        finally { movingPanel=false; }
        if (!reason&&!disposed&&panel.active) await activate(true);
        return await report(reason);
      })();
    }
    // The new client can attach and publish its toolbar while a stock window
    // command settles. User operations cannot race that placement change.
    // Text already typed still reaches the document when the user has just switched to another tab.
    const report = message.type==='liveStatus'||message.type==='liveSeen'||message.type==='liveKeep';
    const typed = message.type==='liveEdit'||report;
    if (!typed&&(!panel.active||(movingPanel&&!checkpoint&&message.type!=='viewerCodeReady'))) return false;
    // Sync reports describe edits still on their way, so they cannot wait in line behind them.
    if (report) return adapter.receive(message);
    if (language.has(message.type)) {
      commands++;
      return idle.then(()=>current===client ? adapter.receive(message) : false).finally(()=>{commands--;});
    }
    const previous = idle;
    pending++;
    if (!checkpoint) commands++;
    const task = previous.then(()=>{
      if (current!==client&&!retainOnDetach.has(message.type)) return false;
      if (message.type==='moveLabDraftOpen') opening=false;
      return dispatch(message,adapter,client.sourceError);
    });
    idle = task.catch(()=>{}).finally(()=>{pending--;if(!checkpoint)commands--;});
    return task;
  }

  function canCloseTab(requester) {
    // The requester's serialized Close is itself one pending command.
    const own = requester ? 1 : 0;
    return !disposed && current?.ready && !movingPanel && pending === own && commands === own &&
      adapter && !adapter.pending() && adapter.canCloseTab?.() === true;
  }
  return { receive, movementStatus, activate, canCloseTab };
}

function makeBridge(raw, connected) {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), n=>n.toString(16).padStart(2,'0')).join('');
  const waiting = [];
  let ready = false, focusOnAttach = false;
  const focusEditor = () => document.dispatchEvent(new Event('viewerCodeMovementFocus'));
  const start = () => { if (!ready) raw.postMessage({type:'viewerCodeAttach',client:id}); };
  const send = message => raw.postMessage({type:'viewerCodeClient',client:id,message});
  addEventListener('message',({data})=>{
    if (data?.type==='viewerCodeActivate') {
      if (!ready&&data.focusOnAttach===true) focusOnAttach=true;
      start();
      if (ready&&data.focusClient===id) focusEditor();
      return;
    }
    if (data?.type!=='viewerCodeAttachment' || data.client!==id || ready) return;
    if (!data.generation) { connected(data);return; }
    ready=true;
    connected(data);
    if (focusOnAttach) { focusOnAttach=false;focusEditor(); }
    for (const message of waiting.splice(0)) send(message);
  });
  return {
    start, getState:()=>raw.getState(), setState:value=>raw.setState(value),
    postMessage(message) {
      if (ready) return send(message);
      if (waiting.length<64) waiting.push(message);
    }
  };
}

function clientScript() { return '('+makeBridge.toString()+')'; }

module.exports = { createClientSession, clientScript, movementStatus: panel => moving.get(panel)?.() };

