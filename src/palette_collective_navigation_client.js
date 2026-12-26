'use strict';

function styles() {
  return '.collective-review-navigation{border:1px solid var(--vscode-panel-border);padding:6px;margin-block:6px}.collective-review-navigation summary{cursor:pointer}.collective-review-navigation label,.collective-review-navigation button{margin-inline-end:6px}.collective-review-navigation p{margin:6px 0 0}';
}

function clientScript() {
  return `
let collectiveReviewNavigationState={key:'',open:false,request:''};
let collectiveReviewNavigationListener=null;
${attachCollectiveNavigation.toString()}
`;
}

function attachCollectiveNavigation(host, model, post) {
  if (!host || !model?.navigation) return;
  const current = model.navigation, key = String(model.inventoryHash || '');
  if (collectiveReviewNavigationState.key !== key) {
    collectiveReviewNavigationState = { key, open: false, request: '' };
  }
  const state = collectiveReviewNavigationState;
  const accepted = Boolean(state.request && model.navigationRequestId === state.request);
  if (accepted) state.request = '';
  const previous = host.querySelector('.collective-review-navigation');
  const filters = document.createElement('details');
  filters.className = 'collective-review-navigation';
  filters.innerHTML = '<summary>Contact sheet review filters</summary><div><label>Show <select aria-label="Contact sheet review filter">' +
    '<option value="all">All matching images</option><option value="uncovered">Uncovered colors</option><option value="excluded">Excluded content</option>' +
    '<option value="changed">Source changed since review</option></select></label><button type="button">Next unresolved image</button></div>' +
    '<p class="muted" role="status" aria-live="polite"></p>';
  const select = filters.querySelector('select'), next = filters.querySelector('button');
  const status = filters.querySelector('p');
  select.value = current.mode;
  next.disabled = !current.nextUnresolvedId || Boolean(state.request);
  select.disabled = Boolean(state.request);
  function load(nextUnresolved) {
    const requestId = Date.now() + '-' + Math.random().toString(16).slice(2);
    state.request = requestId;
    state.focusAction = nextUnresolved ? 'next' : 'filter';
    select.disabled = next.disabled = true;
    status.textContent = 'Loading the contact sheet review…';
    post('contactNavigation', { mode: select.value, nextUnresolved, requestId });
  }
  select.onchange = () => load(false);
  next.onclick = () => load(true);
  const summary = current.visibleCount + ' matching image(s) across all pages · ' + current.selectedCount +
    ' selected · ' + current.hiddenSelectedCount + ' selected image(s) hidden by current filters.' +
    (current.mode === 'changed' && model.navigation.changedEvidenceAvailable === false ? ' No prior source hashes are available for comparison.' : '');
  status.textContent = state.request ? 'Loading the contact sheet review…' : summary;
  if (collectiveReviewNavigationListener) removeEventListener('message', collectiveReviewNavigationListener);
  collectiveReviewNavigationListener = event => {
    const reply = event.data;
    if (!filters.isConnected || reply?.type !== 'paletteCollectiveNavigationFailed' || !state.request || state.request !== reply.navigationRequestId) return;
    state.request = '';
    select.value = current.mode;
    select.disabled = false;
    next.disabled = !current.nextUnresolvedId;
    status.textContent = reply.reason || summary;
  };
  addEventListener('message', collectiveReviewNavigationListener);
  filters.open = previous?.open ?? state.open;
  state.open = filters.open;
  filters.ontoggle = () => { state.open = filters.open; };
  if (previous) previous.replaceWith(filters);
  else host.prepend(filters);
  if (accepted && filters.open) (state.focusAction === 'next' && !next.disabled ? next : select).focus();
}

module.exports = { clientScript, styles, attachCollectiveNavigation };
