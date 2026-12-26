'use strict';
// Make / edit template: the step tabs, Back and Next on one line, and the step's common tasks as grouped rows.
// Presentation only. The buttons are the ones showWorkflow made, with their own handlers; nothing is re-created.
function client() {
  const doc = document;
  const GROUPS = [
    ['resume', 'Unsaved images', ['resume']],
    ['sff', 'This character', ['templateCsUseSffSprites', 'templateUseSffSprites', 'templateReturnToTarget']],
    ['files', 'Files and folders', ['templateChooseImages', 'collectFiles', 'templateScanFolder', 'scanFolder', 'templateScanIndexedFolder', 'templateCsScanIndexedFolder']],
    ['current', 'Current template', ['templateEditExisting']],
    ['review', 'Review a copy', ['templateReviewDerivative', 'templateReviewExpansion', 'templateReviewCandidate']]
  ];
  const make = (tag, name, text) => { const node = doc.createElement(tag); if (name) node.className = name; if (text) node.textContent = text; return node; };
  const notes = (id, session) => {
    const target = session.context.kind === 'existing-sff';
    if (id === 'sff') return target ? 'The source SFF is not rewritten. Use sprites also offers another SFF.' : imageDraftKept() ? 'Return keeps this draft. Resume it on this step.' : '';
    if (id === 'resume') return 'Same images and choices. Kept until VS Code closes or reloads.';
    if (id === 'files') return target ? 'The current character stays open and unchanged.' : '';
    if (id === 'current') return 'Edits the primary template. Submitted copies never enter this path.';
    if (id === 'review') return 'Kept separate. Only a final reviewed promotion can update the primary.';
    return '';
  };
  const row = button => {
    const item = make('span', 'tpl-choice'), hint = button.querySelector(':scope>small'), label = (button.querySelector(':scope>b') || button).textContent;
    item.append(button);
    if (hint) {
      const text = make('p', 'tpl-hint', hint.textContent);
      text.dataset.ikmHelp = label; text.dataset.ikmHelpMode = 'popover';
      hint.remove(); item.append(text);
    }
    return item;
  };
  // Before each redraw the tabs go back to their own place, so other workflows see the page unchanged.
  function release(sections) {
    for (const line of sections.querySelectorAll('.tpl-steps')) {
      const tabs = line.querySelector('.step-tabs');
      if (tabs) line.before(tabs);
      line.remove();
    }
  }
  function apply(sections, paths, session, step) {
    const tabs = sections.querySelector('.step-tabs'), guide = sections.querySelector('.step-guide'), actions = guide?.querySelector('.step-guide-actions');
    if (!tabs || !guide || tabs.hidden) return;
    const line = make('div', 'tpl-steps'), back = actions?.querySelector('#flowBack'), next = actions?.querySelector('#flowNext');
    tabs.before(line);
    line.append(...[back, tabs, next].filter(Boolean));
    actions?.remove();
    for (const tab of tabs.querySelectorAll('.step-tab')) tab.title = tab.textContent;
    guide.classList.add('tpl-guide');
    const host = sections.querySelector('.workflow-panel>.quick-paths');
    if (!host) return;
    host.classList.add('tpl-choices'); host.dataset.templateStep = step; host.dataset.templateOwner = session.context.kind;
    const buttons = [...host.querySelectorAll(':scope>.quick-path')];
    if (step !== 'source') { const list = make('div', 'tpl-list'); list.append(...buttons.map(row)); host.append(list); return; }
    const rest = new Map(buttons.map((button, index) => [button, paths[index]?.action.replace(/^post:/, '').replace(/^resume:.*/, 'resume') || '']));
    const place = (id, title, members) => {
      if (!members.length) return;
      const group = make('div', 'tpl-group'), head = make('h3', '', title), list = make('div', 'tpl-list'), note = notes(id, session);
      head.id = 'templateChoice-' + id; group.dataset.choice = id;
      group.setAttribute('role', 'group'); group.setAttribute('aria-labelledby', head.id);
      list.append(...members.map(row));
      if (note) list.append(make('span', 'tpl-note', note));
      group.append(head, list); host.append(group);
      for (const button of members) rest.delete(button);
    };
    for (const [id, title, order] of GROUPS) place(id, title, order.flatMap(action => [...rest].filter(entry => entry[1] === action).map(entry => entry[0])));
    // A route added later is shown rather than lost.
    place('other', 'More', [...rest.keys()]);
  }
  return { release, apply };
}

function clientScript() {
  return `const templateSteps=(${client.toString()})();
const templateStepsShowWorkflow=showWorkflow;
if(!data.templateCompanion)showWorkflow=()=>{templateSteps.release(sections);templateStepsShowWorkflow();if(activeMode==='template')templateSteps.apply(sections,quickPaths(activeMode,activeStep),session,activeStep)};`;
}

function styles() {
  const line = 'var(--vscode-panel-border,#80808059)';
  return [
    '.tpl-steps{display:flex;align-items:center;gap:3px;min-width:0;padding:3px 0;border-bottom:1px solid ' + line + '}',
    'body[data-palette-route]:not([data-palette-route="workflows"]):not([data-palette-group="template"]) .tpl-steps{display:none!important}',
    '#sections .tpl-steps>.step-tabs{display:flex;flex:1 1 0;flex-wrap:nowrap;min-width:0;gap:2px;margin:0;padding:0;overflow:hidden;background:transparent}',
    '#sections .tpl-steps button{box-sizing:border-box;height:26px;min-height:26px!important;margin:0;padding:0 8px!important;font-size:12px!important;line-height:1.2;white-space:nowrap}',
    '#sections .tpl-steps>button{flex:0 0 auto}',
    // Tabs shorten to their numbers as room runs out; the current step always keeps its whole name.
    '#sections .tpl-steps .step-tab{display:block;flex:0 1 auto;min-width:26px;overflow:hidden;text-align:left;text-overflow:ellipsis}',
    '#sections .tpl-steps .step-tab[aria-selected="true"]{flex-shrink:0;max-width:100%;border-color:var(--vscode-focusBorder,Highlight)!important;box-shadow:inset 0 -3px 0 var(--vscode-focusBorder,Highlight)!important;font-weight:600}',
    '#sections .tpl-steps button:focus-visible{outline:2px solid var(--vscode-focusBorder,Highlight)!important;outline-offset:-2px}',
    '#sections .step-guide.tpl-guide{display:flex;flex-wrap:wrap;align-items:center;gap:2px 8px;margin:3px 0;padding:2px 6px;font-size:12px}',
    '.tpl-guide>div:first-child{display:flex;flex-wrap:wrap;align-items:center;gap:2px 4px}.tpl-guide h2{margin:0!important}',
    '.tpl-guide .template-flow-status{margin:0;font-size:12px}',
    '#sections .quick-paths.tpl-choices{display:block;margin:0 0 4px}',
    '.tpl-group{display:grid;grid-template-columns:112px minmax(0,1fr);align-items:start;gap:0 6px;padding:2px 0;border-bottom:1px solid ' + line + '}',
    '.tpl-group>h3{margin:0;padding:5px 6px;font-size:12px;line-height:16px;font-weight:600}',
    '.tpl-list{display:flex;flex-wrap:wrap;align-items:center;gap:2px 8px;min-width:0}',
    '.tpl-choice{display:inline-flex;flex-wrap:wrap;align-items:center;gap:0 2px;min-width:0;max-width:100%}',
    '#sections .tpl-choice>.quick-path{box-sizing:border-box;width:auto;min-height:24px!important;margin:0;padding:2px 7px!important;font-size:12px!important;line-height:1.3;text-align:left;white-space:normal}',
    '.tpl-choice>.quick-path>b{font-weight:400}',
    '.tpl-note{color:var(--vscode-descriptionForeground);font-size:12px;line-height:1.35;padding:3px 0}',
    '.tpl-hint{flex:1 1 100%;max-width:62ch;margin:0 0 3px;padding:0 7px;color:var(--vscode-descriptionForeground);font-size:11px;line-height:1.35}',
    // The shared help trigger, drawn as the approved round i at row height.
    '#sections:not(#tpl-a):not(#tpl-b):not(#tpl-c) :is(.tpl-choice,.tpl-guide) .ikm-help-trigger{flex:0 0 24px;width:24px!important;min-width:24px!important;height:24px;min-height:24px!important;margin:0;padding:0!important;border-color:transparent!important;background:transparent!important;font-size:0!important;justify-content:center}',
    '#sections:not(#tpl-a):not(#tpl-b):not(#tpl-c) :is(.tpl-choice,.tpl-guide) .ikm-help-trigger>*{display:none!important}',
    '#sections:not(#tpl-a):not(#tpl-b):not(#tpl-c) :is(.tpl-choice,.tpl-guide) .ikm-help-trigger::before{display:inline!important;content:"\\24D8"!important;font:15px/1 "Segoe UI Symbol",var(--vscode-font-family,sans-serif)!important}',
    '#sections:not(#tpl-a):not(#tpl-b):not(#tpl-c) :is(.tpl-choice,.tpl-guide) .ikm-help-trigger:is(:hover,[aria-expanded="true"]){background:var(--vscode-toolbar-hoverBackground,var(--vscode-list-hoverBackground))!important}',
    // An open SFF lists six of these actions again directly below. Only that exact repeat is folded away;
    // rows drawn for another owner (after Return, before the next step change) fold nothing.
    '.workflow-panel:has(>.tpl-choices[data-template-step="source"][data-template-owner="existing-sff"]) [data-body="sources-preflight"]:has(>.source-intake-routes) :is(.source-intake-routes,#collectFiles,#scanFolder){display:none}',
    '@media(max-width:620px){.tpl-group{grid-template-columns:minmax(0,1fr)}.tpl-group>h3{padding:2px 6px 0}}'
  ].join('\n');
}

module.exports = { clientScript, styles };
