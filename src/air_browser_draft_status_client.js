'use strict';

// Answers one question about this Browser document: is anything unapplied?
// status() is true only when that can be shown, false for a known draft and
// null when it cannot be told. It reads no draft contents.
//
// Every form control counts as an edit control unless its id is listed in
// navigationIds, so a control added later blocks until it is classified.

function createAirDraftTracker(env) {
  const { document, navigationIds, probes, ignore = () => false } = env;
  const navigation = new Set(navigationIds), originals = new Map();
  let unknown = false;
  const read = node => node.type === 'checkbox' || node.type === 'radio' ? Boolean(node.checked) : String(node.value);
  const control = node => node && /^(INPUT|SELECT|TEXTAREA)$/.test(node.tagName) && !navigation.has(node.id) && !ignore(node);
  const initial = node => {
    if (node.type === 'checkbox' || node.type === 'radio') return Boolean(node.defaultChecked);
    if (node.tagName !== 'SELECT') return String(node.defaultValue);
    const options = [...node.options], chosen = options.find(option => option.defaultSelected) || options[0];
    return chosen ? String(chosen.value) : '';
  };
  // The value before the user could change it.
  const remember = event => { if (control(event.target) && !originals.has(event.target)) originals.set(event.target, read(event.target)); };
  const edited = event => {
    const node = event.target;
    if (node?.isContentEditable) unknown = true;
    if (control(node) && !originals.has(node)) originals.set(node, initial(node));
  };
  for (const type of ['focusin', 'pointerdown', 'keydown']) document.addEventListener(type, remember, true);
  for (const type of ['input', 'change']) document.addEventListener(type, edited, true);
  return {
    status() {
      try {
        // A removed control still counts: its value may live on in script state.
        for (const [node, original] of originals) if (read(node) !== original) return false;
        if (document.querySelector('dialog[open]')) return false;
        for (const probe of probes) {
          const pending = probe();
          if (pending === true) return false;
          if (pending !== false) return null;
        }
        return unknown ? null : true;
      } catch (_) { return null; }
    }
  };
}

module.exports = { createAirDraftTracker };
