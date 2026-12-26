'use strict';

const { createHmac, randomBytes } = require('node:crypto');

function installClient(token, currentContext, post, onConfirmed) {
  if (!token) return () => null;
  let renderer;
  try { renderer = Array.from(globalThis.crypto.getRandomValues(new Uint8Array(8)), value => value.toString(16).padStart(2, '0')).join(''); }
  catch (_) { return () => null; }
  let identity, announcedContext;
  function announce(context) {
    if (!context || context === announcedContext) return;
    identity = null;
    announcedContext = context;
    post({ type: 'airViewerRendererReady', token, renderer, context });
  }
  window.addEventListener('message', ({data}) => {
    if (data?.type === 'model') return announce(data.model?.sourceReturnContext);
    if (identity || data?.type !== 'airViewerRendererChallenge' || data.token !== token || data.renderer !== renderer ||
        data.context !== announcedContext || !Number.isSafeInteger(data.serial) || !/^[a-f0-9]{64}$/.test(data.lease)) return;
    identity = { token, renderer, lease: data.lease };
    post({ type: 'airViewerRendererConfirm', ...identity, context: data.context, serial: data.serial });
    onConfirmed?.();
  });
  announce(currentContext());
  return () => announcedContext === currentContext() ? identity : null;
}

const signChallenge = (state, renderer, context, serial) => createHmac('sha256', state.secret)
  .update(JSON.stringify([state.token, renderer, context, serial])).digest('hex');

async function acceptMessage(session, message) {
  const state = session.airRenderer;
  if (!state || session.disposed || session.unavailable || session.transferPinned ||
      message.token !== state.token || !session.sourceReturnContext || message.context !== session.sourceReturnContext ||
      typeof message.renderer !== 'string' || !/^[a-f0-9]{16}$/.test(message.renderer)) return;
  if (message.type === 'airViewerRendererReady') {
    state.secret ??= randomBytes(32);
    const serial = ++state.issued, { renderer, context } = message;
    const lease = signChallenge(state, renderer, context, serial);
    try { await session.panel.webview.postMessage({ type: 'airViewerRendererChallenge', token: state.token, renderer, context, serial, lease }); } catch (_) {}
    return;
  }
  const { renderer, context, serial, lease } = message;
  if (message.type !== 'airViewerRendererConfirm' || !state.secret || !Number.isSafeInteger(serial) ||
      serial <= (state.current?.serial ?? 0) || serial > state.issued || lease !== signChallenge(state, renderer, context, serial)) return;
  // Ready messages cannot displace an outstanding challenge. Only a newer verified confirmation retires the origin.
  state.current = { token: state.token, renderer, context, serial, lease, lastLayerOrderId: 0 };
}

function currentIdentity(session, identity) {
  const current = session.airRenderer?.current;
  return current && current.context === session.sourceReturnContext && identity?.token === current.token && identity.renderer === current.renderer &&
    identity.lease === current.lease ? current : null;
}

module.exports = { installClient, acceptMessage, currentIdentity };
