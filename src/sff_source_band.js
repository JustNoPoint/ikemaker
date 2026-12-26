'use strict';

function client(doc, bridge, initial, readyType, stateType, pending) {
  const row = doc.querySelector('.sff-archive-bar');
  if (!row) return;
  const air = row.querySelector('[data-sff-source-air]');
  const right = row.querySelector('[data-sff-source-right]');
  const floating = row.querySelector('[data-sff-source-float]');
  const status = doc.createElement('span');
  status.dataset.sffSourceStatus = '';
  status.setAttribute('role', 'status');
  row.insertBefore(status, row.querySelector('[data-sff-owner-revert]'));
  const unavailable = 'The exact character assignment is unavailable.';
  let state = initial.source;
  let issue = '';
  let notice = '';
  const hasDraft = () => globalThis.ikemenSffBindingDraftPending?.() === true;
  const reason = option => hasDraft() ? pending : option === 'animationViewer' ?
    state?.airReason ?? unavailable : state?.floatReason ?? unavailable;
  const synchronize = () => {
    const airName = state?.airLabel || 'AIR unavailable';
    if (air.textContent !== airName) air.textContent = airName;
    air.setAttribute('aria-label', state?.airLabel ? 'Open assigned AIR: ' + airName : airName);
    for (const [button, option, label] of [[air, 'animationViewer', airName], [floating, 'floating', 'Float Browser']]) {
      const blocked = reason(option);
      button.setAttribute('aria-disabled', String(Boolean(blocked)));
      if (blocked) button.setAttribute('aria-description', blocked); else button.removeAttribute('aria-description');
      button.title = blocked || label;
    }
    const inspector = doc.getElementById('right1');
    right.setAttribute('aria-pressed', String(Boolean(inspector && !inspector.classList.contains('hidden'))));
    if (!hasDraft() && notice === pending) notice = '';
    if (status.textContent !== (notice || issue)) status.textContent = notice || issue;
    if (notice === pending) row.querySelector('[data-sff-owner-revert]').hidden = false;
    else if (!row.querySelector('[data-sff-owner-status]').textContent) row.querySelector('[data-sff-owner-revert]').hidden = true;
  };
  const open = option => {
    issue = '';
    notice = reason(option);
    synchronize();
    if (!notice) globalThis.ikemakerSffDestination?.request(option);
  };
  air.addEventListener('click', () => open('animationViewer'));
  floating.addEventListener('click', () => open('floating'));
  right.addEventListener('click', () => {
    globalThis.ikemenToggleSffInspector?.();
    synchronize();
  });
  addEventListener('message', ({ data }) => {
    if (data?.type === stateType && data.binding === initial.binding) {
      state = data.state;
      if (notice !== pending) notice = '';
      issue = data.issue || '';
    } else if (!['sffBindingUnlock', 'axesAutoSaved', 'reviewSaved', 'assetHistoryApplied'].includes(data?.type)) return;
    queueMicrotask(synchronize);
  });
  const refresh = () => {
    if (initial.binding) bridge.postMessage({ type: readyType, binding: initial.binding });
  };
  addEventListener('focus', refresh);
  doc.addEventListener('ikemakerSffPendingFileEdits', synchronize);
  for (const event of ['input', 'change', 'click']) doc.addEventListener(event, () => queueMicrotask(synchronize), true);
  queueMicrotask(() => {
    const inspector = doc.getElementById('right1');
    if (inspector) new MutationObserver(synchronize).observe(inspector, { attributeFilter: ['class'] });
    synchronize();
    refresh();
  });
}

module.exports = { client };
