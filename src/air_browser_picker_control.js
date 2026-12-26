'use strict';

// Browser-side AIR file picker control. The select never shows a file the
// Browser is not displaying: a choice is sent to the host and reverted until the
// host replaces the document. While the host asks for draft status the given
// regions are inert, until the host reports a result.

function pickerControlHtml() {
  return '<label class="air-file-picker hidden" id="browserAirFileLabel">AIR file <select id="browserAirFile" aria-label="Connected AIR file" disabled></select></label><span id="browserAirFileStatus" role="status"></span>';
}

function installAirPickerControl(env) {
  const { document, vscode, listen, readDraft, lockTargets } = env;
  const select = document.getElementById('browserAirFile'), label = document.getElementById('browserAirFileLabel'),
    status = document.getElementById('browserAirFileStatus');
  let current = '', locked = [];
  const unlock = () => { for (const node of locked) node.inert = false; locked = []; };
  select.addEventListener('change', () => {
    const id = select.value;
    select.value = current;
    if (!id || id === current) return;
    status.textContent = 'Checking for unapplied edits…';
    vscode.postMessage({ type: 'pickConnectedAir', id });
  });
  listen(message => {
    if (message?.type === 'airPickerFiles' && Array.isArray(message.files)) {
      select.textContent = '';
      current = '';
      for (const file of message.files) {
        const option = document.createElement('option');
        option.value = String(file.id);
        option.textContent = String(file.label);
        select.append(option);
        if (file.current) current = option.value;
      }
      select.value = current;
      const usable = Boolean(current) && message.files.length > 1;
      select.disabled = !usable;
      label.classList.toggle('hidden', !usable);
    } else if (message?.type === 'airPickerDraftQuery' && typeof message.requestId === 'string') {
      // Read before locking, then lock so nothing new can start.
      let clean = null;
      try { clean = readDraft(); } catch (_) { clean = null; }
      unlock();
      if (clean === true) for (const node of lockTargets()) if (node && !node.inert) { node.inert = true; locked.push(node); }
      vscode.postMessage({ type: 'airPickerDraftStatus', requestId: message.requestId, clean });
    } else if (message?.type === 'connectedAirRecoveryStatus') {
      // The pause takes over locking and no result will arrive. This listener
      // must be added before the recovery listener so its own lock stays.
      unlock();
    } else if (message?.type === 'airPickerResult') {
      unlock();
      status.textContent = String(message.message || '');
    }
  });
}

function pickerControlClientScript() {
  return `(${installAirPickerControl.toString()})({document,vscode,listen:handle=>addEventListener('message',event=>handle(event.data)),readDraft:()=>airDraftTracker.status(),lockTargets:()=>document.querySelectorAll('body>:not(script):not(style)')});`;
}

module.exports = { pickerControlHtml, installAirPickerControl, pickerControlClientScript };
