'use strict';

const row = require('./viewer_status_row');

function html() {
  return row.html().replace('role="group"', 'hidden role="group"').replace('Viewer status', 'Text editor status');
}

function styles() {
  return row.styles() + `
#ikmViewerStatus[hidden],body[data-code-status-live] #draftPos{display:none!important}
#ikmViewerStatus>[data-status=position]{flex:0 0 auto;max-width:64%}
`;
}

function mount(install, area, currentDraft, positionAt) {
  const status = document.getElementById('ikmViewerStatus');
  const editor = document.getElementById('draftEditor');
  const notice = document.getElementById('draftNotice');
  function read() {
    const draft = currentDraft();
    const active = Boolean(draft?.live && draft.file && !editor.hidden && !area.readOnly &&
      !notice.hasAttribute('data-live-warning') && Number.isSafeInteger(draft.line) &&
      Number.isSafeInteger(draft.sourceColumn));
    status.hidden = !active;
    document.body.toggleAttribute('data-code-status-live', active);
    if (!active) return { position: '', title: '', version: '', identity: '', context: '' };
    const offset = area.selectionDirection === 'backward' ? area.selectionStart : area.selectionEnd;
    const caret = positionAt(area.value, offset);
    const line = draft.line + caret.line + 1;
    const column = (caret.line === 0 ? draft.sourceColumn : 0) + caret.column + 1;
    const selection = area.value.slice(area.selectionStart, area.selectionEnd);
    // Linked editor text is normalized to LF, whereas source offsets count the document's EOL.
    const count = selection.length + (draft.eol === '\r\n' ? selection.split('\n').length - 1 : 0);
    const language = draft.languageId === 'zss' ? 'ZSS' : draft.languageId === 'ikemen-cns' ? 'CNS' : '';
    return {
      position: 'Ln ' + line + ', Col ' + column + (count ? ' (' + count + ' selected)' : ''),
      title: 'Source line ' + line + ', UTF-16 column ' + column + (count ? '; ' + count + ' source UTF-16 code units selected' : ''),
      version: language,
      identity: draft.fileLabel || draft.file,
      context: document.hasFocus() && document.activeElement === area ? 'Editor focused' : 'Editor unfocused',
      contextTitle: 'Source: ' + draft.file + (draft.owner ? '\nCharacter DEF: ' + draft.owner : '')
    };
  }
  const result = install(null, read, () => null, (_position, data) => ({ text: data.position, title: data.title }));
  const update = () => result.update();
  new MutationObserver(update).observe(editor, { attributes: true, attributeFilter: ['hidden'] });
  new MutationObserver(update).observe(area, { attributes: true, attributeFilter: ['readonly'] });
  new MutationObserver(update).observe(notice, { attributes: true, attributeFilter: ['data-live-warning'] });
  return result;
}

function clientScript() {
  return '(' + mount.toString() + ')((' + row.install.toString() + '),area,()=>draft,search.position)';
}

module.exports = { html, styles, clientScript };
