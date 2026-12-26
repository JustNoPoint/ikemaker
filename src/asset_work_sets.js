'use strict';

const path = require('path');
const { sanitizeWorkSets } = require('./sff_batch_scope');

const KEY = 'ikemaker.assetWorkSets.v1';
const normalize = value => process.platform === 'win32' ? path.resolve(String(value || '')).toLowerCase() : path.resolve(String(value || ''));
const writes = new WeakMap();
const same = (first, second) => JSON.stringify(first) === JSON.stringify(second);
const safeItem = item => sanitizeWorkSets([item])[0];
const validStore = value => value && typeof value === 'object' && !Array.isArray(value);

class AssetWorkSets {
  constructor(state, workspaceRoot = process.cwd()) { this.state = state; this.workspaceRoot = normalize(workspaceRoot); }
  resourceKey(kind, resource) { return `${String(kind)}:${this.workspaceRoot}:${normalize(resource)}`; }
  all(strict = false) {
    const value = this.state?.get?.(KEY);
    if (validStore(value)) return value;
    if (strict && value !== undefined) throw Error('The retained work-set store is invalid and was kept.');
    return {};
  }
  read(kind, resource) { return sanitizeWorkSets(this.all()[this.resourceKey(kind, resource)]); }

  async mutate(kind, resource, transform) {
    if (!this.state?.update) throw Error('Workspace work-set storage is unavailable.');
    const key = this.resourceKey(kind, resource), prior = writes.get(this.state) || Promise.resolve();
    const pending = prior.catch(() => undefined).then(async () => {
      const original = this.all(true)[key];
      if (original !== undefined && !Array.isArray(original)) throw Error('The retained work-set records are invalid and were kept.');
      const serialized = JSON.stringify(original), next = await transform(original || []);
      const all = { ...this.all(true) };
      if (JSON.stringify(all[key]) !== serialized) throw Error('The retained work sets changed while saving. Review them again.');
      if (next.length) all[key] = next;
      else delete all[key];
      try { await this.state.update(KEY, all); }
      catch (cause) { throw Error('Work-set storage reported a save error. Reopen the picker to inspect the current records before retrying.', { cause }); }
      try {
        if (!same(this.all(true)[key], next.length ? next : undefined)) throw Error('The saved records could not be verified.');
      } catch (cause) {
        throw Error('Work-set storage accepted the save but readback could not confirm it. Reopen the picker before retrying.', { cause });
      }
      return sanitizeWorkSets(next);
    });
    writes.set(this.state, pending);
    try { return await pending; }
    finally { if (writes.get(this.state) === pending) writes.delete(this.state); }
  }

  async write(kind, resource, values) {
    return this.mutate(kind, resource, records => [...records.filter(item => !safeItem(item)), ...sanitizeWorkSets(values)]);
  }

  async upsert(kind, resource, value) {
    const valid = safeItem(value);
    if (!valid) throw Error('The new work-set record is invalid.');
    return this.mutate(kind, resource, records => {
      if (records.some(item => item?.id === valid.id && !safeItem(item))) throw Error('An invalid retained record already uses this work-set ID.');
      const next = records.filter(item => item?.id !== valid.id);
      if (next.length >= 100) throw Error('This resource already has 100 retained work-set records.');
      return [...next, valid];
    });
  }

  async remove(kind, resource, id) {
    return this.mutate(kind, resource, records => records.filter(item => item?.id !== id || !safeItem(item)));
  }

  async replace(kind, resource, id, reviewedReplacement) {
    return this.mutate(kind, resource, async records => {
      const matching = records.filter(item => item?.id === id);
      const original = matching.length === 1 && safeItem(matching[0]);
      if (!original) throw Error('The reviewed work set is missing or ambiguous.');
      const replacement = safeItem(await reviewedReplacement(original));
      if (!replacement) throw Error('The reviewed replacement is invalid.');
      if (records.some(item => item !== matching[0] && item?.id === replacement.id)) {
        throw Error('A retained work set already uses the new revision and name.');
      }
      return records.map(item => item === matching[0] ? replacement : item);
    });
  }
}

module.exports = { KEY, AssetWorkSets };
