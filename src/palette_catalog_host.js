'use strict';

/**
 * Shared SFF and Workshop palette catalog selection adapter.
 *
 * The filename is fixed at construction. A request can never choose a file, can
 * only mutate through palette_workshop_browser.select, and never keeps a
 * copy of editor state: every answer comes from a fresh modelFor() read.
 */

const BROWSER_MODULE = './palette_workshop_browser';
const SERVICE_MODULE = './palette_workspace_service';

const MODES = ['associated', 'preview-current'];
const PREVIEW_FIELDS = ['previewTarget', 'previewPalette', 'previewArchive'];
const FILE_FIELDS = ['filename', 'file', 'filepath', 'path', 'archive', 'targetFile'];
const DRAFT_ERROR = 'Finish or revert the retained palette draft before selecting from the catalog.';

function fail(message) {
  throw new Error('Palette catalog host: ' + message);
}

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function checkObject(value, label) {
  if (!isObject(value)) fail(label + ' must be a plain object.');
  return value;
}

function rejectFileChoice(object, label) {
  for (const key of Object.keys(object)) {
    if (FILE_FIELDS.indexOf(key) >= 0) {
      fail(label + ' must never choose a file ("' + key + '"); the host filename is fixed.');
    }
  }
}

function rejectUnknown(object, label, allowed) {
  for (const key of Object.keys(object)) {
    if (allowed.indexOf(key) < 0) fail(label + ' does not allow the field "' + key + '".');
  }
}

function requireFields(object, label, fields) {
  for (const field of fields) {
    if (!Object.prototype.hasOwnProperty.call(object, field)) {
      fail(label + ' must include "' + field + '".');
    }
  }
}

function checkIndex(value, label) {
  if (!Number.isInteger(value) || value < 0) fail(label + ' must be a non-negative integer.');
  return value;
}

function checkMode(value, label) {
  if (typeof value !== 'string' || MODES.indexOf(value) < 0) {
    fail(label + ' must be exactly "associated" or "preview-current".');
  }
  return value;
}

function matchesIdentity(expected, actual, label) {
  checkObject(actual, label);
  rejectUnknown(actual, label, ['physicalIndex', 'group', 'number']);
  requireFields(actual, label, ['physicalIndex', 'group', 'number']);
  if (!isObject(expected) ||
      actual.physicalIndex !== expected.physicalIndex ||
      actual.group !== expected.group ||
      actual.number !== expected.number) {
    fail(label + ' no longer matches the current catalog model. Re-read and start again.');
  }
}

function createCatalogHost(options) {
  const config = checkObject(options, 'options');
  rejectUnknown(config, 'options', ['filename', 'assertCurrent']);

  const filename = config.filename;
  if (typeof filename !== 'string' || !filename) fail('filename must be a non-empty string.');

  const assertCurrent = config.assertCurrent;
  if (typeof assertCurrent !== 'function') {
    fail('assertCurrent is required and must be a synchronous function; refusing to run without it.');
  }

  function helpers() {
    const browser = require(BROWSER_MODULE);
    if (!browser || typeof browser.modelFor !== 'function' || typeof browser.select !== 'function') {
      fail('The palette workshop browser is unavailable.');
    }
    const service = require(SERVICE_MODULE);
    if (!service || typeof service.paletteWorkspaceService !== 'function') {
      fail('The palette workspace service is unavailable.');
    }
    return {browser: browser, service: service};
  }

  function admit(envelope) {
    const box = checkObject(envelope, 'envelope');
    rejectUnknown(box, 'envelope', ['bindingGeneration', 'sourceFingerprint', 'request']);
    rejectFileChoice(box, 'envelope');
    if (!Number.isInteger(box.bindingGeneration) || box.bindingGeneration < 0) {
      fail('envelope.bindingGeneration must be a non-negative integer.');
    }
    if (typeof box.sourceFingerprint !== 'string' || !box.sourceFingerprint) {
      fail('envelope.sourceFingerprint must be a non-empty string.');
    }
    // Fail closed on staleness before anything at all is read or changed.
    const result=assertCurrent(box);
    if(result===false || typeof result?.then==='function') fail('Owner validation must succeed synchronously.');
    const request = checkObject(box.request === undefined ? {} : box.request, 'envelope.request');
    rejectFileChoice(request, 'envelope.request');
    return request;
  }

  function readModel(browser) {
    const model = browser.modelFor(filename);
    if (!isObject(model) || model.filename !== filename) {
      fail('The catalog model for the fixed filename is unavailable.');
    }
    return model;
  }

  return {
    read: function read(envelope) {
      const request = admit(envelope);
      rejectUnknown(request, 'envelope.request', ['revision', 'expectedHash']);
      const {browser} = helpers();
      const model = readModel(browser);
      if (Object.prototype.hasOwnProperty.call(request, 'revision') && request.revision !== model.sessionRevision) {
        fail('The palette session changed. Re-read the catalog.');
      }
      if (Object.prototype.hasOwnProperty.call(request, 'expectedHash') && request.expectedHash !== model.sourceHash) {
        fail('The source fingerprint changed. Re-read the catalog.');
      }
      return model;
    },

    select: function select(envelope) {
      const request = admit(envelope);
      const type = request.type;
      if (typeof type !== 'string' ||
          ['selectPalette', 'paletteSpriteMode', 'associatedSpriteSelect'].indexOf(type) < 0) {
        fail('The catalog only selects "selectPalette", "paletteSpriteMode" or "associatedSpriteSelect".');
      }
      const {browser, service} = helpers();
      const model = readModel(browser);
      requireFields(request, 'envelope.request', ['revision', 'expectedHash']);
      if (request.revision !== model.sessionRevision) {
        fail('The palette session changed. Re-read the catalog before selecting.');
      }
      if (request.expectedHash !== model.sourceHash) {
        fail('The source fingerprint changed. Re-read the catalog before selecting.');
      }

      const session = service.paletteWorkspaceService().snapshot(filename) || {};
      if (session.stale || session.externalConflict) fail('Resolve the stale palette session or source conflict before selecting.');
      if (session.preview && session.preview.dirty) fail(DRAFT_ERROR);
      if (session.interaction && session.interaction.checkpoints && session.interaction.checkpoints.length) fail(DRAFT_ERROR);

      const forward = {type, revision: request.revision, expectedHash: request.expectedHash};

      if (type === 'selectPalette') {
        rejectUnknown(request, 'envelope.request', ['type', 'physicalIndex', 'mode', 'revision', 'expectedHash']
          .concat(PREVIEW_FIELDS));
        const index = checkIndex(request.physicalIndex, 'request.physicalIndex');
        const row = (model.palettes || []).find(function (item) {
          return Number.isInteger(item.physicalIndex) && item.physicalIndex === index;
        });
        if (!row) fail('There is no catalog palette at physical index ' + index + '. Re-read the catalog.');
        forward.physicalIndex = index;

        const present = PREVIEW_FIELDS.filter(function (field) {
          return Object.prototype.hasOwnProperty.call(request, field);
        });
        if (present.length && present.length !== PREVIEW_FIELDS.length) {
          fail('A preview drag must carry previewTarget, previewPalette and previewArchive together; a normal click must omit all of them.');
        }
        if (Object.prototype.hasOwnProperty.call(request, 'mode')) checkMode(request.mode, 'request.mode');

        if (present.length) {
          if (request.mode !== 'preview-current') fail('A preview drag must set mode to exactly "preview-current".');
          if (model.previewDropAllowed !== true) fail('This palette cannot be dropped as a preview right now. Re-read the catalog.');
          if (typeof request.previewArchive !== 'string' || request.previewArchive !== model.filename) {
            fail('The preview archive must be exactly the host filename; drag previews cannot change files.');
          }
          if (!isObject(model.previewSprite)) fail('There is no current indexed sprite to preview. Re-read the catalog.');
          matchesIdentity(model.previewSprite, request.previewTarget, 'request.previewTarget');
          matchesIdentity(row, request.previewPalette, 'request.previewPalette');
          forward.mode = 'preview-current';
          forward.previewTarget = request.previewTarget;
          forward.previewPalette = request.previewPalette;
          forward.previewArchive = request.previewArchive;
        } else if (request.mode !== undefined) {
          if (request.mode !== 'associated') fail('A normal palette click only allows mode "associated".');
          forward.mode = 'associated';
        }
      } else if (type === 'paletteSpriteMode') {
        rejectUnknown(request, 'envelope.request', ['type', 'mode', 'revision', 'expectedHash']);
        forward.mode = checkMode(request.mode, 'request.mode');
        if (!isObject(model.selection) || !model.selection.palette) {
          fail('Select a palette in the catalog before changing the palette sprite mode.');
        }
      } else {
        rejectUnknown(request, 'envelope.request', ['type', 'value', 'revision', 'expectedHash']);
        forward.value = checkIndex(request.value, 'request.value');
        const rows = isObject(model.paletteAssociations) && Array.isArray(model.paletteAssociations.rows)
          ? model.paletteAssociations.rows
          : null;
        if (!rows) fail('The selected palette has no sprite associations. Re-read the catalog.');
        const found = rows.some(function (row) {
          return Number.isInteger(row.physicalIndex) && row.physicalIndex === forward.value;
        });
        if (!found) fail('That sprite is not associated with the selected palette.');
      }

      // Delegate unchanged: the browser keeps sole ownership of every guard and mutation.
      browser.select(filename, forward);
      return readModel(browser);
    }
  };
}

module.exports = {createCatalogHost: createCatalogHost};
