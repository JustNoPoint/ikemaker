'use strict';

// Page side of LIVE typing, run inside the shared editor's closure. One edit is in flight at a time and only the
// newest text follows it. Text that could not be written stays on screen or in the held box. Unconfirmed and held
// text is also kept in the webview's saved state, so it survives a page reload. It is only ever written when the
// user asks, over the same owner, file and link it was typed in, and after the document it replaces has been shown.
const MARKUP = '<div id="liveBar" hidden style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:2px 0">' +
  '<strong id="liveMode" role="status"></strong><button type="button" id="liveSwitch"></button></div>' +
  '<div id="liveHeld" role="group" aria-label="Your text that was not written" hidden style="margin:2px 0">' +
  '<span id="liveHeldWhy" role="status"></span> <strong id="liveHeldCount" role="status"></strong>' +
  '<textarea id="liveHeldText" aria-label="Your unwritten text" readonly rows="3" wrap="off" style="display:block;width:100%;box-sizing:border-box"></textarea>' +
  '<button type="button" id="liveHeldUse">Replace with my text</button> <button type="button" id="liveHeldDrop">Discard my text</button> ' +
  '<button type="button" id="liveHeldNext">Show next kept text</button></div>';

function mount(area, api) {
  const $ = id => document.getElementById(id);
  // Whether every character of `small` is still in `big`, in order: then keeping `big` alone loses nothing typed.
  function covers(big, small) {
    let at = 0;
    for (let i = 0; i < big.length && at < small.length; i += 1) if (big[i] === small[at]) at += 1;
    return at === small.length;
  }
  let link = null, staged = false, epoch = 0, seq = 0, confirmed = '', inFlight = null, composing = false, detached = '';
  let saveWanted = false, kept = [], shown = 0, binding = { owner: '', file: '' }, heldState = null, reported = '', mirrored = '', waiting = [], switching = null, reconnects = 0, insertAfter = null;
  const live = () => Boolean(link) && !staged && Boolean(api.draft()?.live);
  const lagging = () => live() && (inFlight !== null || area.value !== confirmed);
  const send = (type, extra) => api.send(type, { draftId: link, ...extra });
  const mine = entry => entry.link === link && entry.owner === binding.owner && entry.file === binding.file;

  function persist() {
    const unsent = lagging() || live() && detached && area.value !== confirmed;
    const pending = unsent ? { link, ...binding, text: area.value, inFlight: inFlight?.text ?? null } : null;
    api.persist({ kept, pending });
    if (!link) return;
    // Closing the tab destroys this page and its saved state, so the extension holds a copy in memory.
    const texts = kept.filter(entry => entry.owner === binding.owner && entry.file === binding.file).map(entry => entry.text);
    const known = [];
    if (pending) {
      texts.push(pending.text);
      known.push(pending.text);
      if (pending.inFlight !== null) {
        known.push(pending.inFlight);
        if (!covers(pending.text, pending.inFlight)) texts.push(pending.inFlight);
      }
    }
    const copy = { texts: [...new Set(texts)], known }, next = JSON.stringify([link, copy]);
    if (next === mirrored) return;
    mirrored = next;
    send('liveKeep', copy);
  }
  function keep(entry) {
    if (!kept.some(other => other.text === entry.text && other.link === entry.link)) kept.push(entry);
  }
  const keepText = (text, against) => keep({ link, ...binding, text, against });
  // Text that was still unconfirmed when the page or binding went away becomes held text. It is never sent by itself.
  function recover() {
    const saved = api.stored();
    if (!saved) return;
    for (const entry of saved.kept || []) keep({ ...entry, against: null });
    const pending = saved.pending;
    if (!pending) return;
    const origin = { link: pending.link, owner: pending.owner, file: pending.file, against: null, unsent: true };
    keep({ ...origin, text: pending.text });
    if (pending.inFlight !== null && !covers(pending.text, pending.inFlight)) keep({ ...origin, text: pending.inFlight });
  }
  // A warning look only, on the notice while the live link is lost and on the kept text. Text, focus and labels are
  // unchanged; viewer_code_surface.js styles the marker.
  const flag = () => $('draftNotice').toggleAttribute('data-live-warning', Boolean(detached) && !staged);
  function render() {
    flag();
    shown = Math.min(shown, Math.max(kept.length - 1, 0));
    const entry = kept[shown];
    $('liveHeld').hidden = !entry;
    $('liveHeldText').value = entry?.text ?? '';
    if (!entry) return;
    const usable = live() && !detached && mine(entry);
    $('liveHeldUse').disabled = !usable;
    $('liveHeldNext').hidden = kept.length < 2;
    $('liveHeldCount').textContent = kept.length > 1 ? 'Kept text ' + (shown + 1) + ' of ' + kept.length + '.' : '';
    const why = usable ? 'Your text was not written. Both versions are kept: the editor shows the document.' :
      'This text was kept from typing that was not written. It cannot be written back from here; copy it if you need it.';
    // Set only when it changes, so that the announcement is not repeated.
    if ($('liveHeldWhy').textContent !== why) $('liveHeldWhy').textContent = why;
  }

  function fileState() {
    const tools = $('codeFileTools');
    if (!tools) return;
    tools.hidden = !live();
    for (const button of tools.querySelectorAll('button')) {
      button.disabled = !live() || Boolean(detached || switching) || (button.id !== 'codeFileSave' && lagging());
    }
  }

  function bar() {
    fileState();
    render();
    $('liveBar').hidden = !link;
    if (!link) return;
    $('liveMode').textContent = staged ? 'STAGED — nothing changes until reviewed Apply' : detached ?
      'LIVE — disconnected' : 'LIVE — typing changes the open VS Code document';
    $('liveSwitch').textContent = staged ? 'Back to LIVE' : 'Staged changes…';
    $('draftMenu').setAttribute('aria-label', 'Editing commands (these change the ' + (staged ? 'draft only' : 'VS Code document') + ')');
    area.setAttribute('aria-label', staged ? 'Code range draft' : 'Live code range');
    if (!staged) for (const id of ['draftReview', 'draftApply', 'draftCancelReview', 'draftClose']) $(id).hidden = true;
  }
  // Saves unwritten text and tells the host what the document cannot know: the last edit sent, and whether newer text
  // is still waiting here. The host alone decides whether that is worth showing.
  function settle() {
    fileState();
    persist();
    if (!live()) return;
    const unsent = inFlight ? area.value !== inFlight.text : composing && area.value !== confirmed;
    const report = link + ':' + seq + ':' + unsent;
    if (report === reported) return;
    reported = report;
    send('liveStatus', { seq, unsent });
  }
  function pump() {
    if (!live() || detached || composing || inFlight !== null) return settle();
    if (area.value !== confirmed) {
      inFlight = { seq: ++seq, text: area.value };
      send('liveEdit', { epoch, seq, text: inFlight.text });
    } else {
      if (saveWanted) { saveWanted = false; send('liveSave', { epoch, seq }); }
      for (const next of waiting.splice(0)) next();
    }
    settle();
  }
  function confirmedAs(text) {
    confirmed = text;
    const draft = api.draft();
    if (draft) draft.text = text;
  }
  // Shows the document's text, keeping the caret by the text around it. Local Undo would overwrite it, so it restarts.
  function replace(text) {
    const before = area.value;
    let head = 0, tail = 0;
    while (head < before.length && head < text.length && before[head] === text[head]) head += 1;
    while (tail < before.length - head && tail < text.length - head && before[before.length - 1 - tail] === text[text.length - 1 - tail]) tail += 1;
    const move = at => at <= head ? at : at >= before.length - tail ? at + text.length - before.length : Math.min(at, text.length - tail);
    const start = move(area.selectionStart), end = move(area.selectionEnd), direction = area.selectionDirection, top = area.scrollTop;
    api.load(text, start, end, direction);
    area.scrollTop = top;
  }
  function state(m) {
    if (heldState) heldState = null;
    if (composing) { heldState = m; return; }
    const typed = area.value, sent = inFlight?.text;
    if (m.reason !== 'bound') {
      if (typed !== confirmed && typed !== m.text) keepText(typed, m.text);
      if (sent !== undefined && sent !== m.text && sent !== confirmed && !covers(typed, sent)) keepText(sent, m.text);
    }
    epoch = m.epoch; inFlight = null; saveWanted = false; waiting = [];
    const draft = api.draft();
    if (draft) api.moved(m.line, m.sourceColumn);
    confirmedAs(m.text);
    api.version(m.version);
    if (typed !== m.text) replace(m.text);
    pump();
    render();
    // Says which document text is now on screen.
    send('liveSeen', { version: m.version });
  }

  addEventListener('message', ({ data: m }) => {
    if (!m || typeof m.type !== 'string' || !m.type.startsWith('live') || m.generation !== api.generation() ||
        (m.previous ?? m.draftId) !== link) return;
    if (m.type === 'liveResume') {
      // Back from a staged draft: show the document as it is now.
      api.adopt(m);
    } else if (m.type === 'liveRebound') {
      // The same text was found again: typing that was waiting is sent over the new link.
      link = m.draftId; epoch = m.epoch; seq = m.seq; detached = ''; inFlight = null; binding = { owner: m.owner, file: m.file };
      api.rebind(m);
      api.moved(m.line, m.sourceColumn);
      confirmedAs(m.text);
      pump();
      render();
    } else if (m.type === 'liveState') state(m);
    else if (m.type === 'liveMoved') {
      if (!live()) return;
      // A change held back by composition must not restore the older position.
      if (heldState) heldState = { ...heldState, line: m.line, sourceColumn: m.sourceColumn };
      api.moved(m.line, m.sourceColumn);
    }
    else if (m.type === 'liveAck') {
      if (!inFlight || m.seq !== inFlight.seq) return;
      confirmedAs(inFlight.text); inFlight = null; reconnects = 0;
      api.version(m.version);
      api.note('');
      pump();
      if (area.value === confirmed) api.checked();
    } else if (m.type === 'liveRejected') {
      if (!inFlight || m.seq !== inFlight.seq) return;
      inFlight = null; saveWanted = false; waiting = [];
      api.note(m.message);
      settle();
    } else if (m.type === 'liveDetached') {
      if (inFlight && !covers(area.value, inFlight.text)) keepText(inFlight.text, null);
      detached = m.reason; inFlight = null; saveWanted = false; waiting = [];
      fileState();
      // VS Code may drop an unshown, saved document. Binding again checks the exact same text first.
      if ((m.reason === 'closed' || m.reason === 'replaced') && !reconnects) { reconnects += 1; send('liveReconnect'); return; }
      area.readOnly = true;
      api.note(m.message + ' Your text is kept here; copy it, or reopen the Text Editor Viewer.');
      bar(); settle();
    } else if (m.type === 'liveSaved') {
      api.note(m.ok ? 'Saved.' : m.reason);
    } else if (m.type === 'liveMode') {
      if (recipeRequest && m.mode==='staged') {
        const pending=recipeRequest;
        recipeRequest=null;
        if (!m.ok) {
          area.readOnly=Boolean(detached);
          $('recipeNotice').textContent=m.reason;
        } else if (m.section && pending.offset===m.section.offset) {
          insertAfter={start:pending.offset,run:()=>{
            if (!staged || api.draft()?.live || area.value!==pending.text ||
                area.selectionStart!==pending.offset || area.selectionEnd!==pending.offset) {
              api.note('Text or caret changed. The recipe was not inserted.');return;
            }
            const text=pending.text.slice(0,pending.offset)+m.section.text+pending.text.slice(pending.offset);
            api.insertSection(text,pending.offset+m.section.text.length);
            $('recipeNotice').textContent='Section staged. Review the draft before Apply.';
            document.dispatchEvent(new CustomEvent('viewerCodeReferenceDone'));
            area.focus();
          }};
        }
      }
      if (!m.ok) { insertAfter = null; switching = null; fileState(); if (staged) area.readOnly = false; api.note(m.reason); return; }
      if (m.mode === 'staged') {
        staged = true; switching = null;
        api.closeDraft();
        for (const id of ['draftReview', 'draftApply', 'draftCancelReview', 'draftClose']) $(id).hidden = false;
        bar();
        api.open();
      } else staged = false;
    }
  });

  area.addEventListener('compositionstart', () => { composing = true; });
  area.addEventListener('compositionend', () => {
    composing = false;
    queueMicrotask(() => { if (heldState) state(heldState); else pump(); });
  });
  function requestSave() {
    if (!live() || switching) return;
    if (detached) return api.note('Not saved: the live text is disconnected.');
    saveWanted = true;
    pump();
  }
  if ($('codeFileTools')) {
    $('codeFileSave').onclick = requestSave;
    $('codeFileNew').onclick = () => { if (live() && !detached && !switching && !lagging()) api.route({type:'viewerCodeNewNative'}); };
    $('codeFileOpen').onclick = () => { if (live() && !detached && !switching && !lagging()) api.route({type:'viewerToolbarAction',actionId:'viewer_code.open'}); };
  }
  document.addEventListener('keydown', event => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 's' || !live()) return;
    event.preventDefault();
    event.stopPropagation();
    requestSave();
  }, true);

  api.mountEntry(area, api, () => live() && !switching && !detached && !composing && !lagging() && !area.readOnly);
  let recipeRequest;
  document.addEventListener('viewerStageRecipe', ({detail:offer})=>{
    const say=text=>{ $('recipeNotice').textContent=text; };
    if (!live() || switching || detached || composing || lagging()) return say('Return to synchronized live text before staging.');
    if (area.selectionStart!==area.selectionEnd) return say('Clear the selection and choose a blank line.');
    recipeRequest={text:area.value,offset:area.selectionStart};
    area.readOnly=true;
    switching='staged';
    fileState();
    send('liveMode',{mode:'staged',recipe:{offer,offset:recipeRequest.offset,epoch}});
  });
  function toStaged(after) {
    if (!live() || detached || switching) return false;
    if (lagging()) { waiting.push(() => toStaged(after)); pump(); return true; }
    insertAfter = after ? { run: after, start: area.selectionStart } : null;
    switching = 'staged';
    fileState();
    send('liveMode', { mode: 'staged' });
    return true;
  }
  $('liveSwitch').onclick = () => {
    // Nothing may be typed into a draft that is about to be dropped.
    if (staged) { area.readOnly = true; send('liveMode', { mode: 'live' }); }
    else toStaged();
  };
  $('liveHeldUse').onclick = () => {
    const entry = kept[shown];
    if (!entry || !live() || detached || composing || !mine(entry)) return;
    if (lagging()) return api.note('Wait until your current typing is written, then try again.');
    if (entry.against !== confirmed) {
      entry.against = confirmed;
      return api.note('The document has changed since this text was kept. Check it, then press Replace with my text again.');
    }
    kept.splice(shown, 1);
    api.commit(entry.text);
    persist();
    render();
  };
  $('liveHeldDrop').onclick = () => { kept.splice(shown, 1); persist(); render(); };
  $('liveHeldNext').onclick = () => { shown = (shown + 1) % kept.length; render(); };
  recover();
  persist();
  render();

  // Held text exists only on this page, so closing it counts as losing unwritten work.
  const dirty = globalThis.ikemenDraftDirty;
  globalThis.ikemenDraftDirty = () => kept.length > 0 || Boolean(dirty?.());

  return {
    input: () => pump(),
    lagging,
    after: next => { waiting.push(next); pump(); },
    toStaged,
    adopted(m) {
      if (m.live) {
        recover();
        binding = { owner: m.owner, file: m.file };
        link = m.draftId;
        // Text from a closed tab of these lines: its link is gone, so it can only be copied or discarded.
        for (const text of m.recovered || []) {
          if (!kept.some(entry => entry.text === text)) kept.push({ link: 'closed', ...binding, text, against: null });
        }
        staged = false; epoch = m.epoch; seq = m.seq; inFlight = null; detached = ''; area.readOnly = false;
        confirmed = m.text;
        if (document.querySelector('#codeTabs .file-tab[aria-current]') && document.querySelector('.air-header-tools'))
          send('liveHeaderReady', { version:m.version });
        // Unsent text that the document now holds was written after all; the rest is shown against this text.
        kept = kept.filter(entry => !(entry.unsent && mine(entry) && entry.text === m.text));
        for (const entry of kept) if (mine(entry)) entry.against ??= m.text;
        api.moved(m.line, m.sourceColumn);
        bar();
        api.note('LIVE: changes go straight into the VS Code document. Ctrl+S saves.' +
          (m.discarded ? ' The unchanged staged draft was closed with its Undo/Redo history.' : ''));
        pump();
      } else {
        staged = true;
        area.readOnly = false;
        bar();
        if (insertAfter) {
          const pending = insertAfter;
          insertAfter = null;
          area.setSelectionRange(pending.start, pending.start);
          setTimeout(pending.run, 0);
        }
      }
    },
    restore(retained) {
      if (retained?.mode === 'staged') { link = retained.liveId; staged = true; bar(); }
    },
    // A staged draft that was applied or closed hands typing back to the live document.
    stagedEnded() { if (staged && link) send('liveMode', { mode: 'live' }); }
  };
}

function clientScript() {
  return '(' + mount.toString() + ')(area,{mountEntry:' + require('./viewer_code_entry_actions').mount.toString() + ',send,note,generation:()=>generation,draft:()=>draft,commit:text=>commit(text,text.length,text.length),insertSection:(text,pos)=>commit(text,pos,pos),' +
    'route:m=>vscode.postMessage(m),stored:()=>vscode.getState()?.ikemenLive,persist:value=>vscode.setState({...vscode.getState(),ikemenLive:value}),' +
    'version:v=>{ack=v;if(draft)draft.version=v},rebind:m=>{draft=m;ack=m.version},' +
    'moved:(line,column)=>{if(!draft)return;draft.line=line;draft.sourceColumn=column;$("draftFile").textContent=draft.fileLabel+":"+(line+1);' +
    'const head=$("codeContextLine");if(head)head.lastChild.textContent=" · Line "+(line+1);' +
    'if(!$("draftGotoBar").hidden)$("draftGotoHint").textContent="Draft lines 1\\u2013"+search.lineCount(area.value)+"; draft line 1 is source line "+(line+1);' +
    'updatePos();scheduleDiagnostics()},adopt:m=>{adoptDraft(m);liveLink.adopted(m)},' +
    'load:(text,s,e,d)=>{clearLanguageState();resetHistory(text);area.value=text;area.setSelectionRange(s,e,d);lastSel=[s,e,d||"none"];' +
    'area.dispatchEvent(new Event("select"));keepHistory();updatePos();scheduleDiagnostics()},' +
    'checked:()=>{keepHistory();scheduleDiagnostics()},' +
    'closeDraft:()=>{draft=null;closing=false;clearLanguageState();closeFind(false);closeGoto(false);hideDiff();show(false)},' +
    'open:()=>{openReq=++requestSequence;send("moveLabDraftOpen",{selectionEpoch,requestId:openReq})}})';
}

module.exports = { MARKUP, clientScript, mount };
