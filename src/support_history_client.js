'use strict';

// The parts the Update Center and the Text Viewer's sidebar share, so both show the same record in the same way.
function supportView() {
  const STATES = [['all', 'All'], ['limited', 'In your build'], ['other', 'Not in your build'], ['unverified', 'Unverified'], ['supported', 'Supported now']];
  const SORTS = [['new', 'Newest first'], ['name', 'By name'], ['state', 'By status']];
  const make = (tag, text, name) => { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (name) node.className = name; return node; };
  const day = value => new Date(value).toLocaleDateString([], { dateStyle: 'medium' });
  const fill = (select, options) => select.replaceChildren(...options.map(([value, label]) => { const node = make('option', label); node.value = value; return node; }));
  function select(rows, { query = '', state = 'all', sort = 'new' }) {
    const wanted = query.trim().toLowerCase(), rank = STATES.map(([id]) => id), name = (a, b) => a.name.localeCompare(b.name);
    return rows.filter(row => (state === 'all' || row.state === state) && (!wanted || `${row.name} ${row.kind}`.toLowerCase().includes(wanted)))
      .sort((a, b) => (sort === 'new' ? b.foundAt.localeCompare(a.foundAt) : sort === 'state' ? rank.indexOf(a.state) - rank.indexOf(b.state) : 0) || name(a, b));
  }
  // act(action, id) asks the host, which copies or opens only what it has stored for that record.
  function detail(row, act) {
    const box = make('div', undefined, 'support-detail'), add = (tag, text, name) => { const node = make(tag, text, name); box.append(node); return node; };
    const line = (title, text) => { if (!text) return; const node = add('p'); node.append(make('strong', title + ': '), document.createTextNode(text)); };
    add('p', row.stateText + '.');
    line('Found', day(row.foundAt) + (row.revision ? `, development commit ${row.revision}` : ''));
    line('What changed', row.changed + (row.about ? '. ' + row.about : ''));
    line('Engine builds', row.where.join('. '));
    const more = (row.checked || []).filter(text => !row.where.some(item => item.startsWith(text.split(':')[0])));
    if (more.length) line('Checked by IKEMaker', more.join('. '));
    if (row.form && row.note) line(row.form, row.note);
    line('Works now', row.works);
    line('Missing in IKEMaker', row.missing);
    line('Why', row.why);
    if (row.reference) {
      line(row.reference.title, row.reference.from);
      const code = add('pre', row.reference.text); code.tabIndex = 0; code.setAttribute('aria-label', `${row.reference.title}, read-only`);
      add('p', row.reference.warning);
    }
    if (row.referenceNote) add('p', row.referenceNote);
    const actions = add('div', undefined, 'actions');
    const button = (label, action) => { const node = make('button', label, 'secondary'); node.type = 'button'; node.dataset.support = action; node.onclick = () => act(action, row.id); actions.append(node); };
    if (row.reference) button('Copy', 'copy');
    if (row.link) button('Open source page', 'source');
    if (row.events.length > 1) line('History', row.events.map(event => `${day(event.at)}: ${event.text}`).join('. '));
    return box;
  }
  return { STATES, SORTS, fill, select, detail, day };
}

module.exports = { client: () => '(' + supportView.toString() + ')()' };
