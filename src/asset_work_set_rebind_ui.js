'use strict';

const { reviewWorkSetRebind, saveReviewedRebind } = require('./asset_work_set_rebind');

async function reviewSavedWorkSet(api, store, kind, resource, items, readSnapshot) {
  const picked = await api.window.showQuickPick(items.map(item => ({
    label: item.name, description: item.entryIds.length + ' saved identities', item
  })), { title: 'Choose a work set to review and rebind' });
  if (!picked) return false;
  const review = reviewWorkSetRebind(kind, resource, picked.item, await readSnapshot());
  const blocking = row => row.status === 'missing' || row.status === 'ambiguous';
  const rows = review.entries.map(row => ({
    label: row.identity, description: row.status + (row.moved ? ` · archive ${row.fromIndex} → ${row.toIndex}` : ''),
    detail: blocking(row) ? 'Check to explicitly exclude this identity.' :
      row.status === 'unchanged' ? 'Identity and saved evidence match.' : 'Keeping this row accepts the current source evidence.', row
  }));
  if (review.entries.every(blocking)) {
    await api.window.showQuickPick(rows, { title: 'No identities can be rebound', placeHolder: 'All saved identities are missing or ambiguous. The existing work set remains saved.' });
    return false;
  }
  const excluded = await api.window.showQuickPick(rows, { title: 'Review every saved work-set identity',
    placeHolder: 'Check each missing or ambiguous row to exclude it. Changed and unverified rows are reviewed again before saving.',
    canPickMany: true, matchOnDescription: true, matchOnDetail: true });
  if (!excluded) return false;
  if (excluded.length !== review.entries.filter(blocking).length || excluded.some(item => !blocking(item.row))) {
    throw Error('Check every missing or ambiguous identity, and leave the remaining rows unchecked.');
  }
  const statuses = ['unchanged', 'changed', 'unverified', 'missing', 'ambiguous']
    .map(status => review.entries.filter(row => row.status === status).length + ' ' + status).join(', ');
  const moved = review.entries.filter(row => row.moved).length;
  const choice = 'Save Reviewed Rebind';
  if (await api.window.showWarningMessage(`Rebind “${review.workSetName}” to the current source?`, {
    modal: true, detail: `${statuses}. ${moved} moved physical position(s). Confirm to accept the current versions of changed and unverified rows and remove the explicitly excluded identities from this saved selection.`
  }, choice) !== choice) return false;
  await saveReviewedRebind(store, review, readSnapshot, excluded.map(item => item.row.savedId));
  await api.window.showInformationMessage(`Rebound “${review.workSetName}”. Choose the saved work set to use it.`);
  return true;
}

module.exports = { reviewSavedWorkSet };
