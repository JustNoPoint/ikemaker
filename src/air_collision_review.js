'use strict';

const path = require('node:path');
const { randomUUID } = require('node:crypto');

const SCHEME = 'ikemaker-air-collision-review';
const providers = new WeakMap();
const openReviews = new WeakMap();
const ENDING = { '\r\n': 'CRLF', '\n': 'LF', '\r': 'CR' };
const ROWS_PER_EDGE = 3;
const DISPLAY_CHARS = 420;
const MAX_SOURCE_UNITS = 120;
const REVIEW_LINE_UNITS = 60;
const REVIEW_LINE_BUDGET = 38;
const PATH_ROW_UNITS = 44;
const MAX_PATH_ROWS = 12;
const pathGraphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const noOwner = 'No verified DEF binding';

function pathWidth(value) {
  let units = 0;
  for (const character of value) units += character === '\t' ? 8 :
    /[WMmw@%&]/u.test(character) || character.codePointAt(0) > 127 ? 2 : 1;
  return units;
}

function wrapPathValue(value) {
  if (/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value)) return { rows: [], issue: 'nonprinting' };
  let prefix = '';
  if (value.startsWith('\\\\') || value.startsWith('//')) {
    const separator = value[0];
    const device = ['?', '.'].includes(value[2]) && value[3] === separator;
    const extendedUnc = device && value.slice(4, 8).toUpperCase() === 'UNC' + separator;
    prefix = value.slice(0, extendedUnc ? 8 : device ? 4 : 2);
  }
  const tokens = Array.from(pathGraphemes.segment(value.slice(prefix.length)), item => item.segment);
  if (prefix) tokens.unshift(prefix);
  const widths = tokens.map(pathWidth);
  const rows = [];
  for (let start = 0; start < tokens.length;) {
    if (/^\s/u.test(tokens[start])) return { rows: [], issue: 'wrapping' };
    let width = 0, last = start, separatorBreak = start, end = start;
    for (; end < tokens.length && width + widths[end] <= PATH_ROW_UNITS; end++) {
      width += widths[end];
      if (/\s$/u.test(tokens[end]) || /^\s/u.test(tokens[end + 1] || '')) continue;
      last = end + 1;
      if (width >= PATH_ROW_UNITS / 2 && /[\\/]$/u.test(tokens[end])) separatorBreak = last;
    }
    const next = end === tokens.length ? last : separatorBreak > start ? separatorBreak : last;
    if (next === start) return { rows: [], issue: 'wrapping' };
    rows.push(tokens.slice(start, next).join(''));
    start = next;
  }
  return { rows, issue: '' };
}

function pathExcerpt(rows, unit) {
  if (rows.length <= 4) return rows;
  const omitted = rows.length - 4;
  return [...rows.slice(0, 2), `… ${omitted} ${unit} ${omitted === 1 ? 'row' : 'rows'} not shown …`, ...rows.slice(-2)];
}

function collisionReviewPaths(air, owner = '', compact = false) {
  const parts = value => {
    const filename = (/^(?:[A-Za-z]:[\\/]|\\\\)/u.test(value) ? path.win32 : path).basename(value);
    return filename && value.endsWith(filename) ? { folder: value.slice(0, -filename.length), filename } : {};
  };
  const source = parts(air), definition = parts(owner);
  const sameFolder = source.folder && source.folder === definition.folder;
  const pathDetails = ['AIR path', air, '', 'Owner DEF path', owner || noOwner].join('\n');
  const sections = sameFolder ? [
    ['Shared folder', source.folder], ['AIR filename', source.filename], ['Owner DEF filename', definition.filename]
  ] : [['AIR path', air, source.filename], ...(owner ? [['Owner DEF path', owner, definition.filename]] : [])];
  const wrapped = sections.map(([label, value, filename]) => ({ label, ...wrapPathValue(value), filename }));
  const overflow = wrapped.some(section => section.issue) ||
    wrapped.reduce((count, section) => count + section.rows.length, 0) > MAX_PATH_ROWS;
  const issues = [];
  if (wrapped.some(section => section.issue === 'nonprinting')) issues.push('A path contains non-printing characters.');
  if (wrapped.some(section => section.issue === 'wrapping')) issues.push('A path cannot be wrapped visibly without losing its characters.');
  if (compact) {
    const role = (label, filename) => {
      const rows = filename && wrapPathValue(filename).rows;
      if (!rows?.length) return [label, '… Filename not shown …'];
      if (rows.length <= 3) return [label, ...rows];
      return [label, rows[0], `… ${rows.length - 2} filename rows not shown …`, rows.at(-1)];
    };
    return {
      detail: ['Path excerpts. Open Path Details for the exact paths.',
        sameFolder ? '… Shared folder not shown …' : '… AIR folder not shown …',
        ...role('AIR filename', source.filename),
        ...(owner ? [...(sameFolder ? [] : ['… Owner DEF folder not shown …']), ...role('Owner DEF filename', definition.filename)] :
          ['Owner DEF: ' + noOwner]), ...issues].join('\n'),
      pathDetails, issues
    };
  }
  const blocks = wrapped.map(({ label, rows, issue, filename }) => {
    if (!overflow) return [label, ...rows].join('\n');
    if (issue) {
      const nameRows = filename ? wrapPathValue(filename).rows : [];
      if (nameRows.length) return [label, '… Folder not shown …', ...pathExcerpt(nameRows, 'filename')].join('\n');
      return [label, label === 'Shared folder' ? '… Folder not shown …' : '… Value not shown …'].join('\n');
    }
    return [label, ...pathExcerpt(rows, 'path')].join('\n');
  });
  if (!owner) blocks.push('Owner DEF: ' + noOwner);
  return {
    detail: [overflow ? 'Path excerpts. Open Path Details for the exact paths.' :
      'Line breaks are for display; join path rows with nothing between them.', ...blocks, ...issues].join('\n'),
    pathDetails: overflow ? pathDetails : null, issues
  };
}

function atLineStart(text, offset) {
  return offset === 0 || text[offset - 1] === '\n' || (text[offset - 1] === '\r' && text[offset] !== '\n');
}

function hasFinalNewline(text) {
  return text.endsWith('\n') || text.endsWith('\r');
}

function summarizeSide(text, start, end, boundaryEdit) {
  const endings = new Set(), rows = [];
  let offset = 0, line = 1, anchor;
  function addRow(contentEnd, next, eol) {
    if (eol) endings.add(ENDING[eol]);
    const containsStart = offset <= start && (start < next || (!eol && start === next));
    if (containsStart) anchor = line;
    if (start === end ? !boundaryEdit && containsStart : offset < end && start < next) {
      rows.push({ line, start: offset, contentEnd, end: next, bytes: Buffer.byteLength(text.slice(offset, next)) });
    }
    offset = next;
    line++;
  }
  for (const match of text.matchAll(/\r\n|\r|\n/g)) addRow(match.index, match.index + match[0].length, match[0]);
  if (offset < text.length) addRow(text.length, text.length, '');
  const firstLine = rows[0]?.line, lastLine = rows.at(-1)?.line;
  const range = !rows.length ? 'before line ' + (anchor ?? line) :
    firstLine === lastLine ? 'line ' + firstLine : 'lines ' + firstLine + '–' + lastLine;
  return { text, rows, range, finalNewline: hasFinalNewline(text),
    eol: endings.size === 1 ? endings.values().next().value : endings.size ? 'mixed' : 'none' };
}

function canShowSource(value) {
  return value.length <= MAX_SOURCE_UNITS && pathWidth(value) <= MAX_SOURCE_UNITS &&
    !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value.replaceAll('\t', '')) &&
    !value.split(/\s+/u).some(run => pathWidth(run) > PATH_ROW_UNITS);
}

function sourceOmission(count, bytes, compact) {
  return '… ' + count + ' source ' + (count === 1 ? 'line' : 'lines') +
    ' omitted (' + bytes + ' UTF-8 bytes).' + (compact ? '' : ' Open Full Diff.');
}

function renderSourceSide(label, side, exact, empty, indices, { showExact, compact }) {
  const lines = [];
  let visibleChars = 0, omittedRows = 0, gapRows = 0, gapBytes = 0;
  function flushGap() {
    if (!gapRows) return;
    lines.push(sourceOmission(gapRows, gapBytes, compact));
    omittedRows += gapRows;
    gapRows = gapBytes = 0;
  }
  for (const [index, row] of side.rows.entries()) {
    const content = indices.has(index) && row.contentEnd - row.start <= MAX_SOURCE_UNITS ?
      side.text.slice(row.start, row.contentEnd) : null;
    if (content === null || !canShowSource(content) || visibleChars + content.length > DISPLAY_CHARS) {
      gapRows++;
      gapBytes += row.bytes;
    } else {
      flushGap();
      lines.push(content);
      visibleChars += content.length;
    }
  }
  flushGap();
  if (!lines.length) lines.push(empty);
  if (showExact && omittedRows && exact) {
    const excerpt = 'Exact changed text: ' + exact;
    lines.push(canShowSource(excerpt) ? excerpt : 'Changed text not shown. Open Full Diff.');
  }
  return [label + ' · ' + side.range, ...lines].join('\n');
}

function patchReview(text, patch) {
  const { start, end, before, replacement } = patch;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start ||
      end > text.length || typeof replacement !== 'string' || text.slice(start, end) !== before) {
    throw new Error('The exact AIR source patch could not be presented for review.');
  }
  const after = text.slice(0, start) + replacement + text.slice(end);
  const boundaryEdit = atLineStart(text, start) && (end === text.length || atLineStart(text, end)) &&
    (!replacement || hasFinalNewline(replacement));
  const original = summarizeSide(text, start, end, boundaryEdit);
  const revised = summarizeSide(after, start, start + replacement.length, boundaryEdit);
  const endings = 'EOL: ' + (original.eol === revised.eol ? original.eol : original.eol + ' → ' + revised.eol) +
    '. Final newline: ' + (original.finalNewline === revised.finalNewline ? 'unchanged' : revised.finalNewline ? 'added' : 'removed') + '.';
  return { after, original, revised, boundaryEdit, endings };
}

function edgeRows(count) {
  const rows = new Set();
  for (let index = 0; index < Math.min(count, ROWS_PER_EDGE); index++) {
    rows.add(index);
    rows.add(count - 1 - index);
  }
  return rows;
}

function changedRows(original, revised) {
  const shared = Math.min(original.rows.length, revised.rows.length);
  const equal = (left, right) => {
    const a = original.rows[left], b = revised.rows[right];
    return a.end - a.start === b.end - b.start &&
      original.text.slice(a.start, a.end) === revised.text.slice(b.start, b.end);
  };
  let prefix = 0, suffix = 0;
  while (prefix < shared && equal(prefix, prefix)) prefix++;
  while (suffix < shared - prefix &&
      equal(original.rows.length - 1 - suffix, revised.rows.length - 1 - suffix)) suffix++;
  return count => {
    if (!count) return [];
    const first = Math.min(prefix, count - 1), last = Math.max(first, count - 1 - suffix);
    return [...new Set([first, last, 0, first + 1, last - 1, ...edgeRows(count)]
      .filter(index => index >= 0 && index < count))];
  };
}

function reviewSides(presentation, patch, choose, { showExact = true, compact = false } = {}) {
  const { original, revised, boundaryEdit } = presentation;
  const canShowExact = side => showExact && !boundaryEdit && side.rows.length === 1;
  return {
    beforeDetail: renderSourceSide('Before', original, patch.before, '(Nothing replaced.)',
      choose(original.rows.length), { compact, showExact: canShowExact(original) }),
    afterDetail: renderSourceSide('After', revised, patch.replacement, '(Removed.)',
      choose(revised.rows.length), { compact, showExact: canShowExact(revised) })
  };
}

function describeCollisionPatch(text, patch) {
  const presentation = patchReview(text, patch);
  return { after: presentation.after, ...reviewSides(presentation, patch, edgeRows), endings: presentation.endings };
}

function composeCollisionReview({ air, owner, text, patch, target, impactText, footer }) {
  const presentation = patchReview(text, patch);
  const paths = collisionReviewPaths(air, owner);
  const compose = (pathSummary, sides) => ({
    detail: [pathSummary.detail, target, impactText, sides.beforeDetail, sides.afterDetail,
      presentation.endings, footer].filter(Boolean).join('\n\n'),
    after: presentation.after, pathDetails: pathSummary.pathDetails
  });
  const withinBudget = value => value.detail.split('\n').reduce((total, line) =>
    total + Math.max(1, Math.ceil(pathWidth(line) / REVIEW_LINE_UNITS)), 0) <= REVIEW_LINE_BUDGET;
  const priority = changedRows(presentation.original, presentation.revised);
  const excerpt = (limit, compact = false) => reviewSides(presentation, patch,
    count => new Set(priority(count).slice(0, limit)), { compact });
  const full = compose(paths, excerpt(ROWS_PER_EDGE * 2));
  if (withinBudget(full)) return full;
  const three = excerpt(3, true);
  const reduced = compose(paths, three);
  if (withinBudget(reduced)) return reduced;
  const compact = collisionReviewPaths(air, owner, true);
  const compactThree = compose(compact, three);
  if (withinBudget(compactThree)) return compactThree;
  const compactTwo = compose(compact, excerpt(2, true));
  if (withinBudget(compactTwo)) return compactTwo;
  const compactOne = compose(compact, excerpt(1, true));
  if (withinBudget(compactOne)) return compactOne;

  // With the planner's fixed warnings and bounded line/selection numbers this tier uses
  // at most 28 estimated lines: 6 path, 2 target, 4 impact/ownership, 6 source,
  // 1 EOL, 3 footer and 6 separators. The read-only views retain the full contents.
  return compose({
    detail: ['AIR path not shown.', owner ? 'Owner DEF path not shown.' : 'Owner DEF: ' + noOwner,
      'Open Path Details for the exact paths.', ...compact.issues].join('\n'),
    pathDetails: compact.pathDetails
  }, reviewSides(presentation, patch, () => new Set(), { showExact: false }));
}

function prepareCollisionReview(api, panel, filename, { before, after, pathDetails }) {
  const single = typeof pathDetails === 'string';
  const tabs = api.window?.tabGroups, register = api.workspace?.registerTextDocumentContentProvider;
  if (typeof register !== 'function' || typeof tabs?.onDidChangeTabs !== 'function' || typeof tabs.close !== 'function' ||
      typeof panel.onDidDispose !== 'function' || typeof api.Uri?.from !== 'function' ||
      (single ? typeof api.workspace.openTextDocument !== 'function' || typeof api.window.showTextDocument !== 'function' :
        typeof api.commands?.executeCommand !== 'function')) {
    throw new Error('The read-only AIR review is unavailable. Nothing was applied.');
  }
  const token = randomUUID(), basename = path.basename(filename);
  const uri = side => api.Uri.from({ scheme: SCHEME, authority: token, path: '/' + side + '/' + basename, query: filename });
  const original = single ? null : uri('before'), modified = single ? null : uri('after');
  const details = single ? api.Uri.from({ scheme: SCHEME, authority: token, path: '/AIR Review Path Details (Read Only).txt', query: filename }) : null;
  const resources = single ? [[details.toString(), pathDetails]] : [[original.toString(), before], [modified.toString(), after]];
  let state = providers.get(register);
  if (!state) {
    const contents = new Map();
    state = { contents, registration: api.workspace.registerTextDocumentContentProvider(SCHEME, {
      provideTextDocumentContent: resource => contents.get(resource.toString()) ?? 'This read-only AIR review has closed.'
    }) };
    providers.set(register, state);
  }
  for (const [key, content] of resources) state.contents.set(key, content);
  let opened = false, opening = false, ownerClosed = false, released = false, tabChanges, panelDisposal;
  function release() {
    if (released) return;
    released = true;
    tabChanges?.dispose();
    panelDisposal?.dispose();
    if (openReviews.get(panel) === review) openReviews.delete(panel);
    for (const [key] of resources) state.contents.delete(key);
    if (!state.contents.size) {
      state.registration.dispose();
      providers.delete(register);
    }
  }
  const exactTabs = () => tabs.all.flatMap(group => group.tabs).filter(tab => single ?
    tab.input?.uri?.toString() === resources[0][0] :
    tab.input?.original?.toString() === resources[0][0] && tab.input?.modified?.toString() === resources[1][0]);
  async function close() {
    const owned = exactTabs();
    if (owned.length) await tabs.close(owned, true);
    if (exactTabs().length) throw new Error('The previous read-only AIR review could not be closed.');
    release();
  }
  const review = {
    close,
    discard() { if (!opened && !opening) release(); },
    async open(checkCurrent) {
      const previous = openReviews.get(panel);
      if (previous) await previous.close();
      await checkCurrent();
      if (released || ownerClosed) throw new Error('The AIR viewer closed before its read-only review opened.');
      opening = true;
      try {
        if (single) {
          const document = await api.workspace.openTextDocument(details);
          if (!ownerClosed) await checkCurrent();
          if (ownerClosed) throw new Error('The AIR viewer closed before its read-only review opened.');
          await api.window.showTextDocument(document, { preview: false });
        } else {
          await api.commands.executeCommand('vscode.diff', original, modified, `${basename} · READ-ONLY · Before ↔ After`, { preview: false });
        }
        if (ownerClosed || !exactTabs().length) throw new Error('The exact read-only AIR review could not be opened.');
        opened = true;
        openReviews.set(panel, review);
      } catch (error) {
        try { await close(); } finally { release(); }
        throw error;
      } finally { opening = false; }
    }
  };
  try {
    tabChanges = tabs.onDidChangeTabs(() => {
      if (opened) queueMicrotask(() => { if (!released && !exactTabs().length) release(); });
    });
    panelDisposal = panel.onDidDispose(() => {
      ownerClosed = true;
      if (!opening) void close().catch(() => release());
    });
  } catch (error) {
    release();
    throw error;
  }
  return review;
}

module.exports = { collisionReviewPaths, describeCollisionPatch, composeCollisionReview, prepareCollisionReview };
