'use strict';

// The offline library as read-only pages: bundled guides and references, and the pages the person downloaded. A page is
// only read, never opened as a document, and nothing in it can run: the page is rebuilt from known elements without
// scripts, styles, forms or frames, and the webview policy blocks every script but IKEMaker's own.
const fs = require('fs');
const path = require('path');
const markdown = require('./offline_markdown');

const MAX = 8 * 1024 * 1024;
const esc = markdown.escape;
const GUIDES = [['README.md', 'Start here'], ['stage-creation.md', 'Stage creation'], ['viewer-workspaces.md', 'Connected viewers, layouts, and comparison'], ['cns-to-zss-converter.md', 'Moving from CNS to ZSS'],
  ['native-command-timing.md', 'Native command timing'], ['lua-and-online-safety.md', 'Lua and online safety'], ['visual-code-structure.md', 'Visual code structure'], ['nightly-691cddf.md', 'Stable 1.0.0 and Nightly 691cddf']];
const WIKI = 'https://github.com/ikemen-engine/Ikemen-GO/wiki/';
const day = value => { const date = new Date(value); return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }); };
const safeDecode = value => { try { return decodeURIComponent(value); } catch (_) { return value; } };
// One spelling per address: no scheme, www, .html, index, trailing slash or query, and the wiki's capitals do not matter.
const address = url => { try { const parsed = new URL(url); return `${parsed.hostname.replace(/^www\./, '')}${safeDecode(parsed.pathname)}`.replace(/\/index\.html?$/i, '').replace(/\.html?$/i, '').replace(/\/+$/, '').toLowerCase(); } catch (_) { return ''; } };

function createLibrary({ root, savedRoot, sources, manifest }) {
  const reference = path.join(root, 'reference');
  let index = null;
  const pages = () => {
    if (index) return index;
    index = { byAddress: new Map(), byFile: new Map(), capturedAt: '' };
    try {
      const saved = JSON.parse(fs.readFileSync(path.join(reference, 'manifest.json'), 'utf8')); index.capturedAt = saved.capturedAt || '';
      for (const page of saved.pages || []) { index.byAddress.set(address(page.source), `bundled:reference/${page.file}`); index.byFile.set(`reference/${page.file}`, page.source); }
    } catch (_) { /* The links then stay online links. */ }
    return index;
  };
  const inside = (folder, file) => { const relative = path.relative(folder, file); return relative && !relative.startsWith('..') && !path.isAbsolute(relative); };
  function locate(id) {
    const [kind, ...rest] = String(id).split(':'), name = rest.join(':');
    if (kind === 'saved') { const source = sources.find(item => item.id === name); return source && manifest().sources[name]?.ok ? { file: path.join(savedRoot, source.filename), source } : null; }
    if (kind !== 'bundled' || !name || name.includes('\0')) return null;
    const file = path.resolve(root, name); if (!inside(root, file) || !/\.(?:md|html?|txt)$/i.test(file)) return null;
    // A link inside the folder must not lead out of it.
    try { return inside(fs.realpathSync(root), fs.realpathSync(file)) ? { file, name: path.relative(root, file).replace(/\\/g, '/') } : null; } catch (_) { return null; }
  }
  function text(file) {
    if (fs.statSync(file).size > MAX) throw new Error('This page is too large to show.');
    const bytes = fs.readFileSync(file); try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (_) { return new TextDecoder('windows-1252').decode(bytes); }
  }
  function home() {
    const saved = manifest(), list = rows => `<ul>${rows.join('')}</ul>`, guides = GUIDES.filter(([name]) => fs.existsSync(path.join(root, name)));
    let bundled = '';
    try { bundled = [...text(path.join(reference, 'index.html')).matchAll(/<h2>[\s\S]*?<\/ul>/g)].map(match => match[0]).join('').replace(/href="(?![a-z]+:|#)/gi, 'href="offline:bundled:reference/'); } catch (_) { bundled = '<p>The bundled reference is missing. Reinstall IKEMaker.</p>'; }
    return { id: 'library', title: 'Offline documentation', note: 'Read-only. Works without a connection.', html: `<h1>Offline documentation</h1><h2>IKEMaker guides</h2>${list(guides.map(([name, label]) => `<li><a href="offline:bundled:${esc(name)}">${esc(label)}</a></li>`))}
<h2>Your downloaded pages</h2><p>${saved.updatedAt ? `Last updated ${esc(day(saved.updatedAt))}.` : 'Nothing is downloaded yet. The bundled pages below are complete without it.'}</p>${list(sources.map(source => { const item = saved.sources[source.id];
      return item?.ok ? `<li><a href="offline:saved:${esc(source.id)}">${esc(source.label)}</a>${item.stale ? ' (last saved copy, the latest update failed)' : ''}</li>` : `<li>${esc(source.label)} (${item?.error ? `not available: ${esc(item.error)}` : 'not downloaded'})</li>`; }))}${bundled}` };
  }
  function read(id) {
    if (id === 'library') return home();
    const found = locate(id); if (!found) return null;
    const source = text(found.file), isMarkdown = /\.md$/i.test(found.file), plain = /\.txt$/i.test(found.file);
    const heading = isMarkdown ? /^#\s+(.+)$/m.exec(source)?.[1].replace(/<[^>]*>|[*`]/g, '') : /<title[^>]*>([^<]*)/i.exec(source)?.[1].split('|')[0].trim();
    const item = found.source && manifest().sources[found.source.id], online = found.source ? found.source.url : pages().byFile.get(found.name) || '';
    return { id, title: found.source?.label || GUIDES.find(([name]) => name === found.name)?.[1] || heading || path.basename(found.file),
      note: found.source ? `Read-only copy downloaded ${day(item.updatedAt) || 'earlier'}.${item.stale ? ' The latest update failed.' : ''}` : online && pages().capturedAt ? `Read-only copy from ${day(pages().capturedAt)}, bundled with IKEMaker.` : 'Read-only page, bundled with IKEMaker.',
      online: /^https:\/\//i.test(online) ? online.replace('https://raw.githubusercontent.com/wiki/ikemen-engine/Ikemen-GO/', WIKI).replace(/\.md$/, '') : '',
      folder: found.source ? '' : path.dirname(found.file), html: isMarkdown ? markdown.toHtml(source) : plain ? `<pre>${esc(source)}</pre>` : source };
  }
  // Where a link leads: { page, anchor }, { external } or { missing }.
  function resolve(from, href) {
    const value = String(href || '').trim().slice(0, 4000), hash = value.indexOf('#'), anchor = hash < 0 ? '' : safeDecode(value.slice(hash + 1)), target = hash < 0 ? value : value.slice(0, hash);
    if (/^offline:/i.test(value)) { const id = target.slice(8), known = id === 'library' ? id : safeDecode(id); return known === 'library' || locate(known) ? { page: known, anchor } : { missing: true }; }
    if (!target) return { page: from, anchor };
    const found = from === 'library' ? { file: path.join(root, 'x') } : locate(from); if (!found) return { missing: true };
    let url = '';
    if (/^https?:\/\//i.test(target)) url = target;
    else if (/^[a-z][a-z\d+.-]*:/i.test(target)) return { missing: true };
    else if (found.source) url = new URL(target, found.source.url.replace('https://raw.githubusercontent.com/wiki/ikemen-engine/Ikemen-GO/', WIKI)).href;
    else {
      const file = path.resolve(path.dirname(found.file), safeDecode(target.split('?')[0])), name = path.relative(root, file).replace(/\\/g, '/');
      if (name === 'reference/index.html') return { page: 'library', anchor };
      if (locate(`bundled:${name}`)) return { page: `bundled:${name}`, anchor };
      const online = pages().byFile.get(found.name) || (/(?:^|\/)wiki(?:-source)?\//.test(found.name) ? `${WIKI}Home` : ''); if (!online) return { missing: true };
      url = new URL(target, online).href;
    }
    const wanted = address(url); if (!wanted) return { missing: true };
    // A downloaded page stays with the downloaded pages; a bundled page stays with the bundled ones.
    const own = sources.find(source => [address(source.url), address(source.url.replace('https://raw.githubusercontent.com/wiki/ikemen-engine/Ikemen-GO/', WIKI).replace(/\.md$/, ''))].includes(wanted) && manifest().sources[source.id]?.ok);
    if (found.source && own) return { page: `saved:${own.id}`, anchor };
    if (pages().byAddress.has(wanted)) return { page: pages().byAddress.get(wanted), anchor };
    if (own) return { page: `saved:${own.id}`, anchor };
    return { external: `${url}${hash < 0 ? '' : value.slice(hash)}` };
  }
  return { read, resolve, locate };
}

function client() {
  const KEEP = new Set('A ABBR B BLOCKQUOTE BR CAPTION CENTER CITE CODE COL COLGROUP DD DEL DETAILS DFN DIV DL DT EM FIGCAPTION FIGURE H1 H2 H3 H4 H5 H6 HR I IMG INS KBD LI MARK OL P PRE Q S SAMP SECTION SMALL SPAN STRONG SUB SUMMARY SUP TABLE TBODY TD TFOOT TH THEAD TR TT U UL VAR'.split(' '));
  const DROP = new Set('SCRIPT STYLE NOSCRIPT TEMPLATE IFRAME FRAME FRAMESET OBJECT EMBED APPLET FORM INPUT BUTTON SELECT TEXTAREA SVG MATH LINK META BASE TITLE HEAD AUDIO VIDEO CANVAS PORTAL'.split(' '));
  const $ = id => document.getElementById(id), scroller = $('page'), view = $('view').attachShadow({ mode: 'open' });
  const style = document.createElement('style'); style.nonce = document.querySelector('style').nonce; style.textContent = $('pageStyle').content.textContent; const body = document.createElement('div'); body.className = 'doc'; view.append(style, body);
  let history = [], at = -1, current = null, waiting = 0;
  const say = text => { $('status').textContent = text || ''; };
  const save = () => vscode.setState({ ...vscode.getState(), offlineDoc: current?.id });
  function build(source, base) {
    const parsed = new DOMParser().parseFromString(source, 'text/html'), out = document.createDocumentFragment();
    (function copy(from, to) {
      for (const node of from.childNodes) {
        if (node.nodeType === 3) { to.append(node.data); continue; }
        if (node.nodeType !== 1 || DROP.has(node.tagName.toUpperCase()) || node.classList.contains('offline-nav')) continue;
        if (!KEEP.has(node.tagName)) { copy(node, to); continue; }
        const next = document.createElement(node.tagName);
        for (const name of ['id', 'name', 'title', 'alt', 'colspan', 'rowspan', 'start', 'open', 'align']) if (node.hasAttribute(name)) next.setAttribute(name, node.getAttribute(name));
        if (node.tagName === 'A' && node.hasAttribute('href')) {
          // The address stays data. IKEMaker decides where a link leads.
          next.dataset.href = node.getAttribute('href').trim(); next.setAttribute('role', 'link'); next.tabIndex = 0;
          if (/^https?:/i.test(next.dataset.href)) next.title = next.dataset.href;
        }
        if (node.tagName === 'IMG') {
          const src = node.getAttribute('src') || ''; let local = '';
          if (base && src && !/^[a-z][a-z\d+.-]*:|^\/\//i.test(src)) try { local = new URL(src, base).href; } catch { local = ''; }
          if (!local) { const missing = document.createElement('span'); missing.className = 'missing'; missing.textContent = `[Picture not in this copy${node.alt ? `: ${node.alt}` : ''}]`; to.append(missing); continue; }
          next.src = local; next.loading = 'lazy';
        }
        copy(node, next); to.append(next);
      }
    })(parsed.body, out);
    return out;
  }
  function go(anchor) {
    if (!anchor) return true;
    const spot = [...body.querySelectorAll('[id],a[name]')].find(node => node.id === anchor || node.getAttribute('name') === anchor) || [...body.querySelectorAll('[id],a[name]')].find(node => (node.id || node.getAttribute('name')).toLowerCase() === anchor.toLowerCase());
    if (!spot) return false;
    for (let node = spot.parentElement; node; node = node.parentElement) if (node.tagName === 'DETAILS') node.open = true;
    spot.scrollIntoView({ block: 'start' }); return true;
  }
  const buttons = () => { $('back').disabled = at <= 0; $('forward').disabled = at >= history.length - 1; $('library').disabled = current?.id === 'library'; };
  function outline() {
    const list = $('contents'), heads = [...body.querySelectorAll('h1,h2,h3')].filter(node => node.textContent.trim()); list.textContent = '';
    $('outline').hidden = current.id === 'library' || heads.length < 3;
    for (const [index, head] of heads.slice(0, 600).entries()) { const option = document.createElement('option'); option.value = index; option.textContent = `${'\u00a0\u00a0'.repeat(Number(head.tagName[1]) - 1)}${head.textContent.trim()}`; list.append(option); }
    list.selectedIndex = heads.length ? 0 : -1; list.onchange = () => { heads[list.selectedIndex]?.scrollIntoView({ block: 'start' }); };
  }
  const remember = () => { if (history[at]) history[at].top = scroller.scrollTop; };
  function show(page, anchor, step) {
    if (!step) { remember(); history = history.slice(0, at + 1); history.push({ id: page.id, anchor, top: 0 }); if (history.length > 100) history.shift(); at = history.length - 1; } else at = step.at;
    if (current?.id !== page.id || page.html !== current.html) { current = page; body.replaceChildren(build(page.html, page.base)); outline(); }
    $('title').textContent = page.title; $('note').textContent = page.note; $('online').hidden = !page.online; $('online').title = page.online || '';
    buttons(); say(''); save(); scroller.scrollTop = 0;
    if (step) scroller.scrollTop = history[at].top; else if (!go(anchor)) say('That section is not in this copy of the page.');
    if (!step) scroller.focus({ preventScroll: true });
  }
  const ask = (message, text) => { waiting += 1; say(text || 'Opening…'); vscode.postMessage({ type: 'offlineDocs', request: waiting, ...message }); };
  function move(by) { const to = at + by; if (!history[to]) return; remember(); ask({ action: 'open', id: history[to].id, step: to }); }
  function follow(event) {
    const link = event.composedPath().find(node => node.dataset?.href !== undefined); if (!link) return;
    if (event.type === 'keydown' && event.key !== 'Enter') return;
    event.preventDefault(); ask({ action: 'link', from: current.id, href: link.dataset.href });
  }
  view.addEventListener('click', follow); view.addEventListener('keydown', follow);
  $('back').onclick = () => move(-1); $('forward').onclick = () => move(1); $('library').onclick = () => ask({ action: 'open', id: 'library' });
  $('online').onclick = () => ask({ action: 'online', id: current.id }, 'Opening your web browser…');
  addEventListener('keydown', event => { if (event.altKey && !event.ctrlKey && !event.shiftKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) { event.preventDefault(); move(event.key === 'ArrowLeft' ? -1 : 1); } });
  addEventListener('message', ({ data }) => {
    if (data?.type !== 'offlineDocs') return;
    if (data.request !== undefined && data.request !== waiting) return;
    if (data.page) show(data.page, data.anchor, Number.isInteger(data.step) && history[data.step] ? { at: data.step } : null); else say(data.status);
  });
  vscode.postMessage({ type: 'offlineDocs', action: 'ready', id: vscode.getState()?.offlineDoc || '' });
}

const PAGE_STYLE = `.doc{max-width:980px;margin:0 auto;padding:16px 24px 60px;font:14px/1.6 var(--vscode-font-family);color:var(--vscode-foreground);overflow-wrap:break-word}h1{font-size:24px}h2{font-size:19px;margin-top:28px}h3{font-size:16px;margin-top:22px}h1,h2,h3,h4{line-height:1.3;scroll-margin-top:8px}[data-href]{color:var(--vscode-textLink-foreground);text-decoration:underline;cursor:pointer}[data-href]:focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:2px}code,pre,tt,kbd{font-family:var(--vscode-editor-font-family,monospace);font-size:13px}code,tt{background:var(--vscode-textCodeBlock-background);padding:1px 4px;border-radius:3px}pre{background:var(--vscode-textCodeBlock-background);padding:10px 12px;overflow:auto;white-space:pre;border:1px solid var(--vscode-panel-border)}pre code{padding:0;background:none}table{border-collapse:collapse;display:block;overflow:auto;max-width:100%}th,td{border:1px solid var(--vscode-panel-border);padding:5px 9px;text-align:left;vertical-align:top}blockquote{margin:12px 0;padding:2px 14px;border-left:3px solid var(--vscode-focusBorder)}img{max-width:100%;height:auto}hr{border:0;border-top:1px solid var(--vscode-panel-border)}dt{font-weight:600;margin-top:10px}.missing{color:var(--vscode-descriptionForeground)}`;
function html(header) {
  const shared = require('./shared_workspace_header'), universal = require('./universal_toolbar_webview');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Offline Documentation</title><style>${universal.universalToolbarStyle()}
*{box-sizing:border-box}html,body{height:100%}body{margin:0;display:flex;flex-direction:column;background:var(--vscode-editor-background);color:var(--vscode-foreground);font:13px var(--vscode-font-family)}.shared-workspace-header{flex:none}
.bar{flex:none;display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center;padding:7px 12px;border-bottom:1px solid var(--vscode-panel-border)}.bar button{color:var(--vscode-button-secondaryForeground);background:var(--vscode-button-secondaryBackground);border:1px solid var(--vscode-contrastBorder,transparent);padding:4px 10px;font:inherit;cursor:pointer}.bar button:disabled{opacity:.5;cursor:default}.bar button:focus-visible,.bar select:focus-visible,#page:focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:-1px}
.bar b{font-size:14px}.bar span{color:var(--vscode-descriptionForeground)}.bar label{margin-left:auto}.bar select{max-width:260px;font:inherit;color:var(--vscode-dropdown-foreground);background:var(--vscode-dropdown-background);border:1px solid var(--vscode-dropdown-border,var(--vscode-panel-border));padding:3px}#page{flex:1;min-height:0;overflow:auto}[hidden]{display:none!important}</style></head><body>${header}
<div class="bar" role="toolbar" aria-label="Offline documentation"><button id="back" title="Back (Alt+Left)">Back</button><button id="forward" title="Forward (Alt+Right)">Forward</button><button id="library">Library</button><b id="title" role="heading" aria-level="1"></b><span id="note"></span><label id="outline" hidden>On this page <select id="contents"></select></label><button id="online" hidden>Open original online</button><span id="status" role="status" aria-live="polite"></span></div>
<main id="page" tabindex="0" aria-labelledby="title"><div id="view"></div></main><template id="pageStyle">${PAGE_STYLE}</template><script>const vscode=acquireVsCodeApi();${shared.clientScript()}(${client.toString()})();</script></body></html>`;
}

function createReader(vscode, context, options) {
  const library = createLibrary(options);
  let panel, ready = false, pending = null;
  const send = message => panel?.webview.postMessage({ type: 'offlineDocs', ...message });
  function page(id) {
    const found = library.read(id); if (!found) return null;
    const { folder, ...rest } = found; return { ...rest, base: folder ? `${panel.webview.asWebviewUri(vscode.Uri.file(folder))}/` : '' };
  }
  function show(id, anchor = '', reply = {}) {
    try { const found = page(id); send(found ? { ...reply, page: found, anchor } : { ...reply, status: 'This page is not available offline.' }); }
    catch (error) { send({ ...reply, status: `This page could not be read: ${error.message}` }); }
  }
  async function act(data) {
    const reply = { request: data.request };
    if (data.action === 'ready') { ready = true; const first = pending || { id: library.locate(data.id) ? data.id : 'library' }; pending = null; return show(first.id, first.anchor); }
    if (data.action === 'open') return show(String(data.id), '', { ...reply, step: data.step });
    if (data.action !== 'link' && data.action !== 'online') return undefined;
    const target = data.action === 'online' ? { external: library.read(String(data.id))?.online } : library.resolve(String(data.from), data.href);
    if (target.page) return show(target.page, target.anchor, reply);
    if (!target.external || !/^https?:\/\//i.test(target.external)) return send({ ...reply, status: 'This link leads to a page that is not in the library.' });
    const opened = await vscode.env.openExternal(vscode.Uri.parse(target.external));
    return send({ ...reply, status: opened === false ? 'The page was not opened.' : 'This page is online. It was sent to your web browser.' });
  }
  function open(id = 'library', anchor = '') {
    if (panel) { panel.reveal(); if (ready) show(id, anchor); else pending = { id, anchor }; return panel; }
    pending = { id, anchor }; ready = false;
    const own = panel = require('./viewer_group').trackViewerPanel(vscode.window.createWebviewPanel('ikemenOfflineDocs', 'Offline Documentation', vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true, enableFindWidget: true, localResourceRoots: [vscode.Uri.file(options.root)] }));
    const help = require('./help_workspace'), shared = require('./shared_workspace_header'), universal = require('./universal_toolbar_webview'), surfaceId = 'offline.docs';
    const execute = (...args) => vscode.commands.executeCommand(...args), handlers = { close: () => own.dispose(), help: () => execute('ikemen.help.open') };
    for (const [slot, command] of Object.entries(help.HELP_TOOLBAR_COMMANDS)) handlers[slot] = () => execute(command);
    const dispatcher = universal.createUniversalToolbarDispatcher({ handlersBySurface: { [surfaceId]: handlers }, getToolbar: () => ({ ...help.helpToolbarModel(), surfaceId }) });
    shared.attachObserver(own, surfaceId);
    own.webview.onDidReceiveMessage(async data => {
      if (panel !== own) return undefined;
      if (data?.type === 'offlineDocs') return act(data);
      if (data?.type === universal.MESSAGE_TYPE && Object.hasOwn(handlers, data.slotId)) { try { return await dispatcher.dispatch(surfaceId, data); } catch { return false; } }
      if (shared.isSharedMessage(data)) return shared.handle(data, { panel: own, filename: '', disposed: false }, 'help');
      return require('./launch_controls').handleLaunchMessage(data, undefined, 'help', own);
    });
    own.onDidDispose(() => { if (panel === own) { panel = undefined; ready = false; } });
    own.webview.html = require('./webview_policy').protect(html(shared.html('help', help.helpToolbarModel())), own.webview.cspSource);
    return own;
  }
  return { open, library };
}

module.exports = { createReader, createLibrary, address };
