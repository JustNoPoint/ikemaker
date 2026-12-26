'use strict';

const { parseAir } = require('./air_preview_model');

function resolvedConsumers(actions, authorityAction) {
  const byNumber = new Map(), dependents = new Map();
  for (const entry of actions) {
    const duplicates = byNumber.get(entry.number) || [];
    duplicates.push(entry);
    byNumber.set(entry.number, duplicates);
    const target = entry.copyAction ?? entry.fallthroughAction;
    if (target !== undefined) {
      const incoming = dependents.get(target) || [];
      incoming.push(entry);
      dependents.set(target, incoming);
    }
  }
  const definition = byNumber.get(authorityAction);
  if (definition?.length !== 1 || definition[0].readOnly || !definition[0].frames.length) {
    throw new Error('The authoritative Action is missing or ambiguous. Review its AIR source.');
  }
  const [authority] = definition;
  const fail = entry => {
    throw new Error('Cannot verify the related Copy Action or fallthrough for Action ' + entry.number + '. Review its AIR source.');
  };
  const queue = [{ action: authorityAction, copyDepth: 0 }], consumers = new Map();
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const { action, copyDepth } = queue[cursor];
    for (const entry of dependents.get(action) || []) {
      const via = entry.copyAction !== undefined ? 'copy-action' : 'fallthrough';
      const depth = copyDepth + (via === 'copy-action' ? 1 : 0);
      if (!Number.isSafeInteger(entry.number) || entry.number === authorityAction || consumers.has(entry.number) || byNumber.get(entry.number).length !== 1 ||
          !entry.readOnly || entry.resolvedFrom !== authorityAction || entry.copyError || depth > 8 ||
          via === 'copy-action' && !entry.copyResolved || entry.loopStart !== authority.loopStart ||
          entry.frames.length !== authority.frames.length || entry.frames.some((frame, index) =>
            frame.authorityAction !== authorityAction || frame.rawTime !== authority.frames[index].rawTime)) fail(entry);
      consumers.set(entry.number, { action: entry.number, via, targetAction: action, authorityAction });
      queue.push({ action: entry.number, copyDepth: depth });
    }
  }
  return actions.flatMap(entry => consumers.has(entry.number) ? [consumers.get(entry.number)] : []);
}

// The edit and normal review both operate on one exact AIR document. External/common AIR resolution is outside this proof.
function previewConsumers(before, after, authorityAction) {
  const original = resolvedConsumers(parseAir(before), authorityAction);
  const revised = resolvedConsumers(parseAir(after), authorityAction);
  if (JSON.stringify(original) !== JSON.stringify(revised)) {
    throw new Error('The related Copy Action or fallthrough scope would change. Review the AIR source.');
  }
  return original;
}

module.exports = { previewConsumers };
