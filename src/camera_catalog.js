'use strict';

const { eligible } = require('./released_string_catalog');

function makeParam(name, placeholder, required, type, description) {
  return {
    name: name,
    placeholder: placeholder,
    required: required,
    type: type,
    description: description
  };
}

function projectCamera(entry, snapshot) {
  if (!entry || typeof entry !== 'object') return entry;

  if (String(entry.name).toLowerCase() !== 'camera' || !Array.isArray(entry.params)) return entry;
  const target = snapshot?.target;
  const isNew = eligible(snapshot);
  if (!isNew && !(target?.engine === 'IKEMEN GO' && target.channel === 'stable' && !target.customFork)) return entry;

  const view = makeParam(
    'view',
    'Fighting',
    isNew,
    'enum',
    'Camera mode: Fighting, Follow or Free. Insert the value unquoted (no string quotes).' +
      (isNew ? ' Required.' : ' The selected view persists.')
  );

  const followid = makeParam(
    'followid',
    'ID',
    false,
    'int',
    'Integer player ID to follow when view is Follow.'
  );

  const pos = makeParam(
    'pos',
    '0,0',
    false,
    'float',
    isNew
      ? 'Float x,y. In Free view this is the camera target position; in Follow view it is an offset from the followed player.'
      : 'Camera position as float x,y.'
  );

  const params = [view, followid, pos];

  if (isNew) {
    params.push(
      makeParam(
        'scale',
        '1',
        false,
        'float',
        'Camera zoom scale. Must be a positive finite float.'
      ),
      makeParam(
        'stagebound',
        '1',
        false,
        'bool',
        'Bool. 1 clamps the camera to stage limits; 0 leaves it unclamped.'
      ),
      makeParam(
        'camerabound',
        '1',
        false,
        'bool',
        'Bool. 1 bases player movement restrictions and edge triggers on the controlled camera; 0 uses the Fighting camera. ' +
          'Distinct from Zoom; does not disable ScreenBound or override CustomBoundSet.'
      ),
      makeParam(
        'lag',
        '0',
        false,
        'float',
        'Float camera lag from 0 (inclusive) to 1 (exclusive).'
      ),
      makeParam(
        'endlag',
        '0',
        false,
        'float',
        'Float camera end lag from 0 (inclusive) to 1 (exclusive).'
      ),
      makeParam(
        'time',
        '1',
        false,
        'int',
        'Integer ticks to hold the camera settings. Defaults to 1 tick per execution; 0 releases the camera; ' +
          '-1 holds indefinitely (ZSS time: -1; CNS time = -1).'
      )
    );
  }

  const description = isNew
    ? 'Camera controller (IKEMEN GO Nightly #4285). view is required and inserted unquoted: Fighting, Follow or Free. ' +
      'followid is the integer player ID to follow. pos is float x,y: the Free view target or the Follow view offset. ' +
      'scale must be a positive finite float. stagebound=1 applies stage limits. ' +
      'camerabound=1 bases player movement restrictions and edge triggers on the controlled camera (0 uses the Fighting camera); ' +
      'it is distinct from Zoom and does not disable ScreenBound or override CustomBoundSet. ' +
      'lag and endlag are floats from 0 (inclusive) to 1 (exclusive). ' +
      'time is an integer tick count, default 1 tick per execution; 0 releases the camera; -1 holds indefinitely ' +
      '(ZSS time: -1; CNS time = -1).'
    : 'Camera controller (IKEMEN GO stable). view selects Fighting, Follow or Free, inserted unquoted; the view setting persists. ' +
      'followid is the integer player ID to follow. pos is the camera position as float x,y.';

  return Object.assign({}, entry, { description: description, params: params });
}

module.exports = { projectCamera };
