'use strict';

function styles() {
  return '.palette-usage-variations{display:grid;gap:6px;margin-block:6px}.palette-usage-variations details{border:1px solid var(--vscode-panel-border);padding:6px}.palette-usage-variations .usage-body{display:grid;gap:6px;margin-top:6px}.palette-usage-variations .usage-line,.palette-hue-group-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.palette-usage-variations progress{inline-size:min(22rem,100%)}.palette-usage-variations summary{cursor:pointer}';
}

function clientScript() {
  return `
let paletteUsageVariationsState=null;
let paletteUsageVariationsListener=null;
${attachPaletteUsageVariations.toString()}
`;
}

function attachPaletteUsageVariations(host, live, session, post) {
  if (!host || !live?.available || !live.palette || !Array.isArray(live.colors) || !session?.target?.byteHash) return;
  const previous = host.querySelector('.palette-usage-variations');
  const owner = live.palette, expectedHash = session.target.byteHash, revision = session.revision;
  const key = JSON.stringify([session.target.filename, expectedHash, revision, owner.physicalIndex, owner.group, owner.number]);
  if (paletteUsageVariationsState?.key !== key) {
    paletteUsageVariationsState = { key, jobs: new Map(), alternate: null, result: null, usageOpen: false, hueOpen: false };
  }
  const state = paletteUsageVariationsState;
  const panel = document.createElement('div');
  panel.className = 'palette-usage-variations';
  panel.innerHTML = '<details data-usage-review><summary>Alternate palette usage</summary><div class="usage-body">' +
    '<p class="muted">Choose an authored source palette and project its sprite indexes onto the current preview palette. This reports projected use only.</p>' +
    '<div class="usage-line"><label>Saved scope <select data-alt-usage-scope><option value="current">Current sprite</option><option value="selected">Chosen sprites</option><option value="animation">AIR action</option><option value="family">All sprites authored to the source palette</option></select></label>' +
    '<button type="button" data-alt-usage-review>Review alternate palette usage…</button></div>' +
    '<p data-alt-usage-result role="status" aria-live="polite"></p></div></details>' +
    '<div data-usage-job hidden><progress aria-label="Used-color audit progress"></progress><div class="usage-line"><span role="status" data-usage-progress></span><button type="button" data-usage-cancel>Cancel used-color audit</button></div></div>' +
    '<details data-hue-relationships><summary>Coordinated group hue</summary><div class="usage-body">' +
    '<p class="muted">Choose groups in order. Locks, transparent colors, neutral grays, and each group’s shading stay protected.</p>' +
    '<div class="usage-line"><label>Relationship <select data-hue-relationship><option value="shared-delta">Shared hue shift</option><option value="analogous">Analogous anchored hues</option><option value="complementary">Complementary anchored hues</option></select></label>' +
    '<label>Base shift in degrees <input data-hue-degrees type="number" min="-359" max="359" step="1" required value="30"></label></div>' +
    '<div data-hue-rows></div><div class="usage-line"><button type="button" data-hue-add>Add group</button><button type="button" data-hue-preview>Preview coordinated hue</button></div>' +
    '<p data-hue-status role="status" aria-live="polite"></p></div></details>';
  if (previous) previous.replaceWith(panel);
  else host.append(panel);

  const get = selector => panel.querySelector(selector);
  const review = get('[data-usage-review]'), hue = get('[data-hue-relationships]');
  review.open = state.usageOpen; hue.open = state.hueOpen;
  review.ontoggle = () => { state.usageOpen = review.open; };
  hue.ontoggle = () => { state.hueOpen = hue.open; };
  const result = get('[data-alt-usage-result]'), start = get('[data-alt-usage-review]'), job = get('[data-usage-job]');
  const progress = job.querySelector('progress'), progressText = get('[data-usage-progress]'), cancel = get('[data-usage-cancel]');

  function renderUsage() {
    start.disabled = Boolean(state.alternate?.running);
    result.textContent = [state.notice,state.result].filter(Boolean).join(' ');
    const active = [...state.jobs.values()].at(-1);
    job.hidden = !active;
    if (!active) return;
    cancel.disabled = Boolean(active.cancelling);
    cancel.onclick = () => {
      active.cancelling = true;
      cancel.disabled = true;
      progressText.textContent = 'Cancelling the used-color audit…';
      post('interactionCancelUsage', { requestId: active.requestId });
    };
    if (active.totalSprites > 0) {
      progress.max = active.totalSprites;
      progress.value = active.processedSprites || 0;
      progressText.textContent = (active.cancelling ? 'Cancelling' : 'Auditing') + ' · ' +
        (active.processedSprites || 0) + ' of ' + active.totalSprites + ' sprites';
    } else {
      progress.removeAttribute('value');
      progressText.textContent = active.cancelling ? 'Cancelling the used-color audit…' : 'Preparing the exact used-color audit…';
    }
  }
  start.onclick = () => {
    const requestId = Date.now() + '-' + Math.random().toString(16).slice(2);
    state.alternate = { requestId, running: true, previous:state.lastAlternateResult };
    state.notice='';
    state.result = 'Choose and review the authored source palette.';
    renderUsage();
    post('interactionProjectAlternateUsage', { scope: get('[data-alt-usage-scope]').value, requestId, revision, expectedHash });
  };
  const samePalette = item => item?.physicalIndex === owner.physicalIndex && item.group === owner.group && item.number === owner.number;
  if (paletteUsageVariationsListener) removeEventListener('message', paletteUsageVariationsListener);
  paletteUsageVariationsListener = event => {
    const message = event.data;
    if (!panel.isConnected || !message?.requestId) return;
    if (message.type === 'paletteUsageProgress') {
      if (message.revision !== undefined && message.revision !== revision ||
          message.expectedHash !== undefined && message.expectedHash !== expectedHash) return;
      const alternate = message.requestId === state.alternate?.requestId;
      if (message.phase === 'running') {
        state.notice='';
        const prior = state.jobs.get(message.requestId);
        state.jobs.set(message.requestId, { ...message, cancelling: prior?.cancelling });
      } else {
        state.jobs.delete(message.requestId);
        if (message.phase==='cancelled') {
          state.notice=alternate?'Alternate palette audit cancelled.':'Used-color audit cancelled. Any previous swatch selection was kept.';
        }
        if (alternate && ['cancelled', 'failed'].includes(message.phase)) {
          state.alternate.running = false;
          state.result = state.alternate.previous ? 'Previous result retained. '+state.alternate.previous :
            message.reason || (message.phase==='cancelled'?'':'Alternate palette audit ended before a result was available.');
        }
      }
      renderUsage();
      return;
    }
    if (message.type !== 'paletteAlternateUsageResult' || message.requestId !== state.alternate?.requestId ||
        !state.alternate.running || message.revision !== revision || message.expectedHash !== expectedHash ||
        message.archiveHash !== expectedHash || !samePalette(message.palette)) return;
    state.alternate.running = false;
    state.jobs.delete(message.requestId);
    const source = message.sourcePalette;
    const ids = message.usedIndexes || [];
    state.result = 'Projected from authored palette ' + source.group + ',' + source.number + ' onto preview palette ' +
      owner.group + ',' + owner.number + ' across ' + message.auditedSprites + ' sprite(s). ' +
      (ids.length ? 'Used indexes: ' + ids.join(', ') + '.' : 'No nonzero indexes found in the audited source scope.') +
      (message.complete ? '' : ' Coverage is incomplete.') + ' This does not establish unused indexes.';
    state.lastAlternateResult=state.result;
    renderUsage();
  };
  addEventListener('message', paletteUsageVariationsListener);
  renderUsage();

  const named = live.namedGroups || [], locks = new Set(live.interaction?.lockedIndexes || []);
  const mode = get('[data-hue-relationship]'), body = get('[data-hue-rows]'), degrees = get('[data-hue-degrees]');
  const add = get('[data-hue-add]'), apply = get('[data-hue-preview]'), notice = get('[data-hue-status]');
  const available = named.filter(group => group.id && group.authorityHash && group.membershipHash);
  const groups = [{ id: '', anchor: '' }, { id: '', anchor: '' }];
  function option(select, value, text) {
    const item = document.createElement('option');
    item.value = value;
    item.textContent = text;
    select.append(item);
  }
  function hueRows() {
    const anchored = mode.value !== 'shared-delta';
    const max = mode.value === 'complementary' ? 2 : mode.value === 'analogous' ? 5 : 32;
    if (groups.length > max) groups.splice(max);
    body.replaceChildren();
    groups.forEach((entry, position) => {
      const row = document.createElement('div');
      row.className = 'palette-hue-group-row';
      const groupLabel = document.createElement('label'), groupSelect = document.createElement('select');
      groupLabel.textContent = 'Group ' + (position + 1) + ' ';
      groupSelect.setAttribute('aria-label', 'Group ' + (position + 1));
      groupLabel.append(groupSelect);
      option(groupSelect, '', 'Choose a reviewed group');
      for (const group of available) option(groupSelect, group.id, group.name);
      groupSelect.value = entry.id;
      groupSelect.onchange = () => { entry.id = groupSelect.value; entry.anchor = ''; hueRows(); body.children[position]?.querySelector('select')?.focus(); };
      row.append(groupLabel);
      if (anchored) {
        const anchorLabel = document.createElement('label'), anchorSelect = document.createElement('select');
        anchorLabel.textContent = 'Anchor index ';
        anchorSelect.setAttribute('aria-label', 'Anchor index for group ' + (position + 1));
        anchorLabel.append(anchorSelect);
        option(anchorSelect, '', 'Choose a chromatic index');
        const group = available.find(item => item.id === entry.id);
        for (const index of group?.indexes || []) {
          const c = live.colors[index];
          if (index && !locks.has(index) && c?.[3] > 0 && (c[0] !== c[1] || c[1] !== c[2])) option(anchorSelect, String(index), String(index) + ' · ' + c.join(', '));
        }
        anchorSelect.value = entry.anchor;
        anchorSelect.onchange = () => { entry.anchor = anchorSelect.value; };
        row.append(anchorLabel);
      }
      if (groups.length > 2) {
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Remove group ' + (position + 1);
        remove.onclick = () => { groups.splice(position, 1); hueRows(); add.focus(); };
        row.append(remove);
      }
      body.append(row);
    });
    const disabled = available.length < 2 || Boolean(live.candidateReadOnly);
    add.disabled = disabled || groups.length >= Math.min(max, available.length);
    apply.disabled = disabled;
    notice.textContent = available.length < 2 ? 'Review at least two named groups for this palette first.' :
      live.candidateReadOnly ? 'Refresh the stale candidate before making hue edits.' :
        mode.value === 'analogous' ? 'Offsets from Group 1: 0°, +30°, −30°, +60°, −60° in the selected order.' :
          mode.value === 'complementary' ? 'Group 2 follows Group 1 at 180°.' : 'Every group receives the same signed hue shift.';
  }
  mode.onchange = hueRows;
  add.onclick = () => {
    groups.push({ id: '', anchor: '' });
    hueRows();
    body.lastElementChild?.querySelector('select')?.focus();
  };
  apply.onclick = () => {
    const relation = mode.value, shift = degrees.valueAsNumber, anchors = relation !== 'shared-delta';
    if (!degrees.checkValidity() || !Number.isInteger(shift) || !anchors && shift === 0 ||
        groups.some(entry => !entry.id || anchors && !entry.anchor) || new Set(groups.map(entry => entry.id)).size !== groups.length) {
      notice.textContent = 'Choose different reviewed groups in order, supply required anchors, and enter a valid base shift.';
      return;
    }
    const selected = groups.map(entry => {
      const { id, authorityHash, membershipHash } = available.find(group => group.id === entry.id);
      return { ref: { id, authorityHash, membershipHash }, ...(anchors ? { anchorIndex: Number(entry.anchor) } : {}) };
    });
    post('interactionGroupVariation', { mode: 'relationship', relationship: relation, degrees: shift, groups: selected });
  };
  hueRows();
}

module.exports = { clientScript, styles, attachPaletteUsageVariations };
