'use strict';
const STORE = 'ikemen.viewerCode.insertDefaults.v1';
const LANGS = ['zss', 'ikemen-cns'];
function validTarget(t) {
  return !!t && LANGS.includes(t.languageId) && (t.kind === 'controller' || t.kind === 'trigger') &&
    typeof t.name === 'string' && t.name.length > 0 && t.name.length <= 200 && !/[\r\n\u2028\u2029]/.test(t.name);
}
function keyOf(t) { return JSON.stringify([t.languageId, t.kind, t.name.toLowerCase()]); }
function savedMode(kind) { return kind === 'controller' ? 'all' : 'parentheses'; }
function createPreferences(vscode, workspaceState) {
  let map = null, queue = Promise.resolve(), picking = false;
  function load() {
    if (map) return map;
    map = new Map();
    const raw = workspaceState?.get(STORE);
    if (Array.isArray(raw)) for (const e of raw) {
      if (!Array.isArray(e) || e.length !== 2 || typeof e[0] !== 'string') continue;
      let t = null;
      try {
        const a = JSON.parse(e[0]);
        if (Array.isArray(a) && a.length === 3) t = { languageId: a[0], kind: a[1], name: a[2] };
      } catch { continue; }
      if (validTarget(t) && keyOf(t) === e[0] && e[1] === savedMode(t.kind)) map.set(e[0], e[1]);
    }
    return map;
  }
  function assertTarget(t) {
    if (!validTarget(t)) throw new Error('Invalid insert preference target');
    return t;
  }
  function get(target) { return load().get(keyOf(assertTarget(target))) || 'required'; }
  function enqueue(task) {
    const run = queue.then(task);
    queue = run.then(() => {}, () => {});
    return run;
  }
  async function choose(target, guard) {
    const t = assertTarget(target);
    if (picking) return undefined;
    picking = true;
    try {
      guard();
      const current = get(t), mode = savedMode(t.kind);
      const items = [
        { label: 'Standard template', mode: 'required', description: current === 'required' ? 'Current' : '' },
        { label: t.kind === 'controller' ? 'Include optional parameters as comments' : 'Wrap expression in parentheses',
          mode, description: current === mode ? 'Current' : '' }
      ];
      const pick = await vscode.window.showQuickPick(items, {
        title: `Insertion style for ${t.name} (${t.languageId})`,
        placeHolder: 'Select the default insert style'
      });
      guard();
      if (!items.includes(pick)) return undefined;
      return await enqueue(async () => {
        guard();
        const next = new Map(load()), key = keyOf(t);
        if (pick.mode === 'required') next.delete(key); else next.set(key, pick.mode);
        await workspaceState.update(STORE, Array.from(next));
        map = next;
        return pick.mode;
      });
    } finally { picking = false; }
  }
  return { get, choose };
}
module.exports = { createPreferences };
