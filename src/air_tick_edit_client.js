'use strict';

const tickSelection = require('./air_tick_selection');
const tickInspect = require('./air_tick_inspect');
const { PREVIEW_RATES } = require('./air_playback');
const { interpolationLabels } = require('./air_tick_interpolation');

function install(page) {
  const marker = '<div class="timeline-editor" id="timelineEditor">';
  const frameTools = '<div class="timeline-actions" id="compactFrameTools">';
  const strip = '<div class="strip" id="strip"></div>';
  const previewRate = `<label id="airPreviewRateControl">Preview speed
    <select id="airPreviewRate" aria-label="Preview speed">
      ${PREVIEW_RATES.map(rate => `<option value="${rate}"${rate === 1 ? ' selected' : ''}>${rate}×</option>`).join('')}
    </select>
  </label><details id="airPreviewOptions">
    <summary>Playback range and loop</summary>
    <label>Preview scope <select id="airPreviewScope" aria-label="Preview scope">
      <option value="full">Full Action</option><option value="range">Action tick range</option>
    </select></label>
    <label>Playback loop <select id="airPreviewLoop" aria-label="Playback loop">
      <option value="authored">Authored</option><option value="once">Once</option><option value="repeat">Repeat</option>
    </select></label>
    <div id="airPreviewRange" hidden>
      <label>First preview tick <input id="airPreviewStart" type="number" min="0" step="1"></label>
      <label>Last preview tick (inclusive) <input id="airPreviewEnd" type="number" min="0" step="1"></label>
    </div>
    <label id="airPreviewHoldControl" hidden>Terminal hold limit (preview ticks)
      <input id="airPreviewHold" type="number" min="1" step="1" placeholder="Unlimited">
    </label>
    <button id="airPreviewArm" type="button" title="Use preview settings" aria-label="Use preview settings" data-ikm-action-icon="✓"><span data-ikm-action-label>Use preview settings</span></button>
    <p id="airPreviewSetupStatus" class="muted" role="status"></p>
    <p id="airPreviewProgress" class="muted"></p>
  </details>`;
  const action = (id, label, icon, attributes = '', caption = label) =>
    `<button id="${id}" type="button" aria-label="${label}" title="${label}" data-ikm-action-icon="${icon}" ${attributes}><span data-ikm-action-label>${caption}</span></button>`;
  const sampledForm = (name, inputLabel, icon, inputMode, inputs = [['X', ' X'], ['Y', ' Y']]) => `<div id="airTickSampled${name}" hidden>
    ${action('airTickToggleSampled' + name, 'Edit sampled ' + name + ' at this tick', icon,
      'aria-expanded="false" aria-controls="airTickSampled' + name + 'Form"')}
    <div id="airTickSampled${name}Form" hidden>
      <p id="airTickSampled${name}Status" class="muted"></p>
      <div class="timeline-actions">
        ${inputs.map(([id, suffix]) => `<label>${inputLabel}${suffix} <input id="airTickSampled${name}${id}" type="text" inputmode="${inputMode}" aria-describedby="airTickSampled${name}Status"></label>`).join('')}
        ${action('airTickReviewSampled' + name, 'Review sampled ' + name + '…', '▣')}
        ${action('airTickDiscardSampled' + name, 'Discard sampled ' + name + ' draft', '↶')}
      </div>
    </div>
  </div>`;
  const tickWindow = `<div id="airTickWindow" role="group" aria-label="Tick window" aria-describedby="airTickWindowStatus" tabindex="-1" hidden>
    <div class="air-tick-window-header">
      <div class="air-tick-navigation-group" role="group" aria-label="Step one Action tick">
        ${action('airTickStepBack', 'Previous Action tick', '‹', 'aria-describedby="airTickStepHint"')}
        ${action('airTickStepNext', 'Next Action tick', '›', 'aria-describedby="airTickStepHint"')}
        <span id="airTickStepHint" class="muted" hidden>Switch off Select multiple ticks to step one tick.</span>
      </div>
      <div class="air-tick-navigation-group" role="group" aria-label="Page through Action ticks">
        ${action('airTickWindowBack', 'Previous tick page', '◀')}
        <span id="airTickWindowStatus" aria-live="polite"></span>
        ${action('airTickWindowNext', 'Next tick page', '▶')}
      </div>
      <label for="airTickZoom">Timeline zoom</label>
      <select id="airTickZoom" aria-label="Timeline zoom">
        ${tickSelection.TICK_ZOOM_LEVELS.map((size, index) =>
          `<option value="${size}"${index === 1 ? ' selected' : ''}>${['Detail', 'Standard', 'Overview'][index]} · ${size} ticks</option>`).join('')}
      </select>
    </div>
    <div id="airTickScaleScroll">
      <div id="airTickScale">
        <div class="air-tick-authored-bands">
          <div id="airTickBand" role="img" aria-label="Authored timing"></div>
          <div id="airTickElementControls" role="group" aria-label="Element tick visibility" hidden></div>
        </div>
        <div id="airTickCells" role="group" aria-label="Select ticks"></div>
      </div>
    </div>
    <div id="airTickPosition" class="muted"></div>
  </div>`;
  const clipboard = `<fieldset id="airTickInterpolationTools" hidden>
    <legend>Incoming interpolation</legend>
    <p id="airTickInterpolationStatus" class="muted"></p>
    <div id="airTickInterpolationChoices">
      ${Object.entries(interpolationLabels).map(([kind, label]) =>
        `<label class="timeline-check"><input type="checkbox" data-interpolation-channel="${kind}"> ${label}</label>`).join('')}
    </div>
    ${action('airTickStageInterpolation', 'Stage interpolation changes', '⇝', 'aria-describedby="airTickInterpolationStatus"')}
  </fieldset><fieldset id="airTickPropertyClipboard" hidden>
    <legend>Authored property clipboard</legend>
    <button id="airTickCopyProperties" type="button" aria-label="Copy authored tick properties" title="Copy authored tick properties" data-ikm-action-icon="⧉"><span data-ikm-action-label>Copy authored tick properties</span></button>
    <p id="airTickClipboardSource" class="muted"></p>
    <div id="airTickClipboardFields" role="group" aria-label="Copied fields to paste" hidden></div>
    <div id="airTickClipboardActions" hidden>
      <button id="airTickClipboardAll" type="button" aria-label="Select all supported copied fields" title="Select all supported copied fields" data-ikm-action-icon="✓"><span data-ikm-action-label>Select all</span></button>
      <button id="airTickPreparePropertyPaste" type="button" aria-label="Check property paste" title="Check property paste" data-ikm-action-icon="⌕"><span data-ikm-action-label>Check paste</span></button>
      <button id="airTickReviewPropertyPaste" type="button" aria-label="Review property paste" title="Review property paste" data-ikm-action-icon="▣"><span data-ikm-action-label>Review paste…</span></button>
    </div>
    <p id="airTickClipboardStatus" role="status" class="muted"></p>
  </fieldset><details id="airTickRunClipboard" hidden>
    <summary>Copied tick runs</summary>
    <button id="airTickCopyRuns" type="button" aria-label="Copy selected tick runs" title="Copy selected tick runs" data-ikm-action-icon="⧉"><span data-ikm-action-label>Copy tick runs</span></button>
    <p id="airTickRunSource" class="muted"></p>
    <div id="airTickRunActions" hidden>
      <label>Insert at selected tick<select id="airTickInsertSide"><option value="">Choose side</option><option value="before">Before</option><option value="after">After</option></select></label>
      <button id="airTickCheckInsertion" type="button" aria-label="Check tick insertion" title="Check tick insertion" data-ikm-action-icon="⌕"><span data-ikm-action-label>Check insertion</span></button>
      <button id="airTickReviewInsertion" type="button" aria-label="Review tick insertion" title="Review tick insertion" data-ikm-action-icon="▣"><span data-ikm-action-label>Review insertion…</span></button>
    </div>
    <p id="airTickRunStatus" role="status" class="muted"></p>
  </details>
  <button id="airTickReviewDeletion" type="button" aria-label="Review tick deletion" title="Review tick deletion" data-ikm-action-icon="×" hidden><span data-ikm-action-label>Review tick deletion…</span></button>
  ${action('airTickReviewBalance', 'Balance selected element durations…', '⇄', 'hidden')}
  ${action('airTickReviewConsolidation', 'Review consolidation…', '⇥', 'hidden')}
  <details id="airTickDurationTools" hidden>
    <summary>Redistribute duration</summary>
    <label>Duration selection scope
      <select id="airTickDurationScope">
        <option value="whole-elements">Whole elements</option>
        <option value="selected-runs">Selected tick runs</option>
      </select>
    </label>
    <p id="airTickDurationStatus" role="status" class="muted"></p>
    <div id="airTickDurationFields"></div>
    <div class="air-tick-duration-pages">
      ${action('airTickDurationPrevious', 'Previous duration elements', '◀')}
      <span id="airTickDurationPage"></span>
      ${action('airTickDurationNext', 'Next duration elements', '▶')}
    </div>
    ${action('airTickDurationPreset', 'Use balanced durations', '⇄')}
    ${action('airTickDurationReview', 'Review assigned durations…', '▣')}
    ${action('airTickDurationDiscard', 'Discard duration draft', '↶')}
  </details>`;
  const controls = `<div id="airTickTiming" role="group" aria-label="AIR timing editing">
    <label>Timing <select id="airTimingMode"><option value="traditional">Traditional</option><option value="tick">Per-tick</option></select></label>
    <div id="airTickControls" hidden>
      <label id="airSingleTickInput">Tick (starts at 0) <input id="airEditTick" type="number" min="0" step="1" inputmode="numeric"></label>
      <label><input id="airMultiTick" type="checkbox"> Select multiple ticks</label>
      <div id="airTickRangeInput" role="group" aria-label="Inclusive tick range (starts at 0)" hidden>
        <label>Start tick <input id="airTickRangeStart" type="number" min="0" step="1" inputmode="numeric"></label>
        <label>End tick <input id="airTickRangeEnd" type="number" min="0" step="1" inputmode="numeric"></label>
        ${action('airTickAddRange', 'Add inclusive range', '+')}
        ${action('airTickClearRange', 'Clear ticks', '×')}
        ${action('airTickInspectFirst', 'Inspect first selected tick', '⌕', 'hidden')}
      </div>
      <div id="airTickSpriteActions" role="group" aria-label="Tick sprite actions">
        ${action('airTickPreviousSprite', 'Previous attached sprite', '‹', '', 'Previous sprite')}
        ${action('airTickNextSprite', 'Next attached sprite', '›', '', 'Next sprite')}
        ${action('airTickReviewSprite', 'Review sprite edit…', '▣')}
        ${action('airTickRevertSprite', 'Discard sprite draft', '↶')}
      </div>
      ${action('airTickUseField', 'Use field for selected ticks', '✓', 'hidden')}
      <details id="airTickInspector" hidden>
        <summary>Tick values &amp; edit guidance<span id="airTickInspectorWarning" class="inspect-blocked" hidden> · Edit blocked</span></summary>
        <p id="airTickInspectorSummary" class="muted"></p>
        <label class="timeline-check" id="airTickEndpointScope"><input type="checkbox" id="airTickEditEndpoint" aria-describedby="airTickEndpointScopeStatus"> Edit whole authored element</label>
        <p id="airTickEndpointScopeStatus" class="muted"></p>
        ${sampledForm('Offset', 'Sampled', '±', 'numeric')}
        ${sampledForm('Scale', 'Sampled Scale', '↗', 'decimal')}
        ${sampledForm('Angle', 'Sampled Angle', '↻', 'decimal', [['Degrees', ' (degrees)']])}
        ${sampledForm('Blend', 'Sampled Blend', '◐', 'numeric', [['Src', ' source alpha'], ['Dst', ' destination alpha']])}
        <p id="airTickInspectorBlocked" class="inspect-blocked" hidden></p>
        <div id="airTickInspectorRows" role="list"></div>
      </details>
    </div>
    <span id="airTickStatus" class="muted" role="status"></span>
  </div>`;
  return page.replace(marker, marker + controls).replace(strip, strip + tickWindow)
    .replace(/(<div class="timeline-actions" id="airCompactActionTools">[^]*?)(<\/div>)/, '$1' + previewRate + '$2')
    .replace(frameTools, frameTools + clipboard).replace('</style>', `
    #airPreviewRateControl { display:inline-flex; align-items:center; gap:4px; }
    #airPreviewOptions { flex:1 0 100%; min-width:0; }
    #airPreviewOptions > summary { cursor:pointer; }
    #airPreviewOptions label:not([hidden]) { display:block; }
    #airPreviewOptions input { width:100%; max-width:10ch; }
    #airPreviewOptions p { margin:3px 0; overflow-wrap:anywhere; }
    #airTickTiming { display:flex; flex-wrap:wrap; gap:.4em; align-items:center; grid-column:1/-1; min-width:0; }
    #airTickControls:not([hidden]) { display:flex; flex-wrap:wrap; gap:.4em; align-items:center; }
    #airTickControls input[type=number] { width:8ch; }
    #airTickSpriteActions { display:grid; grid-template-columns:repeat(2,minmax(0,max-content)); flex-basis:100%; min-width:0; gap:.3em; }
    #airTickSpriteActions button { min-width:0; justify-self:start; white-space:normal; overflow-wrap:anywhere; }
    #airTickRangeInput:not([hidden]), .air-tick-window-header { display:flex; flex-wrap:wrap; gap:.3em; align-items:center; }
    .air-tick-navigation-group { display:flex; flex-wrap:wrap; gap:.3em; align-items:center; min-width:0; }
    #airTickWindow:not([hidden]) { display:grid; order:3; flex:none; gap:3px; min-width:0; padding:4px 6px; border-top:1px solid var(--vscode-panel-border); }
    #airTickWindowStatus { min-width:0; overflow-wrap:anywhere; font-variant-numeric:tabular-nums; }
    #airTickScaleScroll { min-width:0; overflow-x:auto; }
    #airTickScale { --air-tick-target:24px; min-width:calc(var(--air-tick-target) * var(--air-tick-cell-count,1)); }
    @media (any-pointer:coarse) {
      #airTickScale { --air-tick-target:44px; }
    }
    #airTickCells, #airTickElementControls:not([hidden]) { display:grid; grid-template-columns:repeat(var(--air-tick-cell-count,1),minmax(0,1fr)); min-width:0; }
    #airTickCells button { min-width:0; min-height:var(--air-tick-target); padding:2px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-variant-numeric:tabular-nums; }
    #airTickCells button[aria-pressed=true] { outline:1px solid var(--vscode-focusBorder); background:var(--vscode-button-background); color:var(--vscode-button-foreground); }
    #airTickCells button[data-selected-count] { border-color:var(--vscode-focusBorder); }
    #airTickCells button:focus-visible, #airTickElementControls button:focus-visible { outline:2px solid var(--vscode-focusBorder); outline-offset:-2px; }
    #airTickPosition { min-height:14px; overflow:hidden; font-size:11px; line-height:14px; text-overflow:ellipsis; white-space:nowrap; font-variant-numeric:tabular-nums; }
    .air-tick-authored-bands { position:relative; min-width:0; }
    #airTickElementControls:not([hidden]) { position:absolute; inset:auto 0 0; height:var(--air-tick-target); }
    #airTickElementControls button { min-width:0!important; width:100%!important; height:100%; padding:0 2px!important; box-sizing:border-box; background:transparent; border:0; border-radius:0; color:inherit; overflow:hidden; font-size:11px; line-height:16px; text-overflow:ellipsis; white-space:nowrap; }
    #airTickElementControls button:hover { background:var(--vscode-toolbar-hoverBackground); }
    #airTickBand:not([hidden]) { position:relative; min-width:0; height:calc(16px + var(--air-tick-target)); }
    #airTickBand .air-tick-span, #airTickBand .air-tick-mark { position:absolute; min-width:0; box-sizing:border-box; }
    #airTickBand .air-tick-span { bottom:0; height:var(--air-tick-target); padding:0 3px; overflow:hidden; white-space:nowrap; text-overflow:ellipsis;
      font-size:11px; line-height:16px; background:var(--vscode-editor-inactiveSelectionBackground,var(--vscode-toolbar-hoverBackground));
      box-shadow:inset -1px 0 var(--vscode-panel-border); color:transparent; }
    #airTickBand .air-tick-span[data-boundary] { border-left:2px solid var(--vscode-focusBorder); }
    #airTickBand .air-tick-mark { top:0; font-size:10px; line-height:14px; font-weight:600; color:var(--vscode-descriptionForeground); white-space:nowrap; }
    #airTickBand .air-tick-mark:not([data-edge]) { transform:translateX(-25%); }
    #airTickBand .air-tick-mark[data-edge="end"] { transform:translateX(-100%); }
    #airTickStatus { overflow-wrap:anywhere; }
    #airTickDurationTools { min-width:0; }
    #airTickDurationTools > summary { cursor:pointer; }
    #airTickDurationFields label { display:grid; grid-template-columns:minmax(0,1fr) minmax(6ch,10ch); align-items:center; gap:4px; }
    #airTickDurationFields input { min-width:0; box-sizing:border-box; }
    .air-tick-duration-pages { display:flex; flex-wrap:wrap; align-items:center; gap:4px; }
    #airTickDurationStatus { overflow-wrap:anywhere; }
    #airTickInspector { flex-basis:100%; min-width:0; }
    #airTickInspector > summary { cursor:pointer; overflow-wrap:anywhere; }
    #airTickInspector p { margin:.2em 0; }
    #airTickSampledOffset input { width:100%; max-width:11ch; }
    #airTickSampledScale input { width:100%; max-width:20ch; }
    #airTickSampledBlend input { width:100%; max-width:20ch; }
    #airTickInspectorRows > div { padding:.15em 0; overflow-wrap:anywhere; }
    #airTickInspectorRows .inspect-label { font-weight:600; margin-right:.4em; }
    #airTickInspectorRows [data-interpolated] .inspect-preview { font-weight:600; }
    #airTickInspectorRows .inspect-why { font-size:.9em; }
    #airTickInspector .inspect-blocked { font-size:.9em; color:var(--vscode-editorWarning-foreground, #b58900); }
    #airTickInterpolationTools, #airTickPropertyClipboard, #airTickRunClipboard { flex:1 1 100%; min-width:0; overflow-wrap:anywhere; }
    #airTickInterpolationTools p, #airTickPropertyClipboard p, #airTickRunClipboard p { margin:.3em 0; }
    #airTickInterpolationChoices { display:flex; flex-wrap:wrap; gap:4px 10px; margin-bottom:6px; }
    #airTickRunClipboard summary { cursor:pointer; }
    #airTickClipboardFields:not([hidden]) { display:grid; gap:.15em; }
    #airTickClipboardActions:not([hidden]) { display:flex; flex-wrap:wrap; gap:.25em; margin-top:.25em; }
    body[data-air-timing-mode="tick"] [data-air-traditional-timing] { display:none !important; }
    </style>`);
}

function runtime(api, ticks, inspect) {
  const get = id => document.getElementById(id);
  const mode = get('airTimingMode');
  if (!mode) return null;
  const controls = get('airTickControls'), input = get('airEditTick'), status = get('airTickStatus');
  const tickWindow = get('airTickWindow'), band = get('airTickBand');
  const previewOptions = get('airPreviewOptions'), previewScope = get('airPreviewScope'), previewLoop = get('airPreviewLoop');
  const previewRange = get('airPreviewRange'), previewStart = get('airPreviewStart'), previewEnd = get('airPreviewEnd');
  const previewHoldControl = get('airPreviewHoldControl'), previewHold = get('airPreviewHold');
  const previewArm = get('airPreviewArm'), previewSetupStatus = get('airPreviewSetupStatus'), previewProgress = get('airPreviewProgress');
  const zoom = get('airTickZoom'), scaleScroll = get('airTickScaleScroll'), scale = get('airTickScale');
  const elementControls = get('airTickElementControls'), tickPosition = get('airTickPosition');
  const multi = get('airMultiTick'), rangeInput = get('airTickRangeInput'), rangeStart = get('airTickRangeStart'), rangeEnd = get('airTickRangeEnd');
  const addRange = get('airTickAddRange'), clearRange = get('airTickClearRange'), cells = get('airTickCells'), windowStatus = get('airTickWindowStatus');
  const inspectFirst = get('airTickInspectFirst'), beginCollision = get('beginBoxEdit');
  const clipboardPanel = get('airTickPropertyClipboard'), copyProperties = get('airTickCopyProperties');
  const interpolationTools = get('airTickInterpolationTools'), interpolationStatus = get('airTickInterpolationStatus');
  const stageInterpolation = get('airTickStageInterpolation');
  const interpolationChoices = [...interpolationTools.querySelectorAll('[data-interpolation-channel]')];
  const clipboardSource = get('airTickClipboardSource'), clipboardFields = get('airTickClipboardFields'), clipboardActions = get('airTickClipboardActions');
  const clipboardStatus = get('airTickClipboardStatus'), clipboardAll = get('airTickClipboardAll');
  const runPanel = get('airTickRunClipboard'), copyRuns = get('airTickCopyRuns'), runSource = get('airTickRunSource');
  const runActions = get('airTickRunActions'), insertSide = get('airTickInsertSide'), runStatus = get('airTickRunStatus');
  const checkInsertion = get('airTickCheckInsertion'), reviewInsertion = get('airTickReviewInsertion');
  const reviewDeletion = get('airTickReviewDeletion'), reviewBalance = get('airTickReviewBalance');
  const reviewConsolidation = get('airTickReviewConsolidation');
  const durationTools = get('airTickDurationTools'), durationFields = get('airTickDurationFields'), durationStatus = get('airTickDurationStatus');
  const durationScope = get('airTickDurationScope');
  const durationPrevious = get('airTickDurationPrevious'), durationNext = get('airTickDurationNext'), durationPageLabel = get('airTickDurationPage');
  const durationPreset = get('airTickDurationPreset'), durationReview = get('airTickDurationReview'), durationDiscard = get('airTickDurationDiscard');
  const preparePaste = get('airTickPreparePropertyPaste'), reviewPaste = get('airTickReviewPropertyPaste');
  const windowBack = get('airTickWindowBack'), windowNext = get('airTickWindowNext'), durationPageSize = 12;
  let tickPageSize = ticks.TICK_ZOOM_LEVELS[1];
  const tickBack = get('airTickStepBack'), tickNext = get('airTickStepNext'), tickStepHint = get('airTickStepHint');
  const previous = get('airTickPreviousSprite'), next = get('airTickNextSprite'), review = get('airTickReviewSprite'), revert = get('airTickRevertSprite');
  const spriteFields = ['timelineGroup', 'timelineIndex', 'frameGroup', 'frameIndexValue'].map(get);
  const propertyFields = [
    ['x', 'X offset', 'timelineX', 'frameX'], ['y', 'Y offset', 'timelineY', 'frameY'],
    ['flags', 'flip', 'timelineFlags', 'frameFlags'], ['scaleX', 'X scale', 'timelineScaleX', 'frameScaleX'],
    ['scaleY', 'Y scale', 'timelineScaleY', 'frameScaleY'], ['angle', 'angle', 'timelineAngle', 'frameAngle'],
    ['blend', 'blend', 'timelineTransparency', 'frameBlend', 'timelineBlendSource', 'timelineBlendDest']
  ].map(([key, label, ...ids]) => ({ key, label, fields: ids.map(get) }));
  const useField = get('airTickUseField'), authoredBlend = get('timelineBlend');
  const [transparency, rightBlend, blendSource, blendDest] = propertyFields.find(({ key }) => key === 'blend').fields;
  const blendInputs = [blendSource, blendDest];
  const blendModeNames = { none: 'Normal', add: 'Add', sub: 'Subtract', subadd: 'Subtract + add' };
  const blendPresets = { none: { mode: 'none' }, a: { mode: 'add', src: 255, dst: 255 },
    a1: { mode: 'add', src: 255, dst: 128 }, s: { mode: 'sub', src: 255, dst: 255 } };
  const customBlendModes = { AS: 'add', SS: 'sub', SAS: 'subadd' };
  const flipSelect = get('timelineFlags');
  const timeFields = [get('timelineTime'), get('frameTime')];
  const inspector = get('airTickInspector'), inspectorSummary = get('airTickInspectorSummary'), inspectorRows = get('airTickInspectorRows');
  const inspectorBlocked = get('airTickInspectorBlocked'), inspectorWarning = get('airTickInspectorWarning');
  const endpointScope = get('airTickEndpointScope'), endpointControl = get('airTickEditEndpoint'), endpointStatus = get('airTickEndpointScopeStatus');
  const sampledForms = Object.fromEntries([
    ['offset', 'Offset', inspect.sampledOffsetForEdit, { x: 'X', y: 'Y' }],
    ['scale', 'Scale', inspect.sampledScaleForEdit, { scaleX: 'X', scaleY: 'Y' }],
    ['angle', 'Angle', inspect.sampledAngleForEdit, { angle: 'Degrees' }],
    ['blend', 'Blend', inspect.sampledBlendForEdit, { src: 'Src', dst: 'Dst' }]
  ].map(([channel, name, baseline, fields]) => [channel, {
    name, baseline,
    panel: get('airTickSampled' + name), status: get('airTickSampled' + name + 'Status'),
    toggle: get('airTickToggleSampled' + name), form: get('airTickSampled' + name + 'Form'),
    review: get('airTickReviewSampled' + name), discard: get('airTickDiscardSampled' + name),
    inputs: Object.fromEntries(Object.entries(fields).map(([key, id]) => [key, get('airTickSampled' + name + id)]))
  }]));
  const hidden = [
    'timelineTime', 'timelineLoopStart', 'timelineInterpolateBlend',
    'timelineInterpolateOffset', 'timelineInterpolateScale', 'timelineInterpolateAngle', 'timelineAdd', 'timelineDuplicate',
    'timelineDelete', 'timelineMoveEarlier', 'timelineMoveLater', 'airOffsetCross', 'timelineApply', 'timelineRevert', 'applyFrame',
    'revertFrame', 'frameTime',
    'editScope', 'linkedFrameScope'
  ];
  for (const id of hidden) {
    const node = get(id);
    (node?.closest('label') || node)?.setAttribute('data-air-traditional-timing', '');
  }
  for (const id of ['timelineBatchFlip', 'timelineBatchBlend', 'timelineBatchScale', 'timelineBatchAngle']) {
    get(id)?.setAttribute('data-air-traditional-timing', '');
  }
  let active = false, selection = null, sequence = 0, stepSequence = 0, stepPending = null, applying = false, draft = null;
  let selectionBinding = '', rangeFrame = null, rangeReference = false, rangeAcceptance = '';
  let livePreview = null;
  let previewConfiguration = null, previewConfigurationAction = null, previewConfigurationBinding = '';
  let clipboard = null, clipboardBinding = '', clipboardSequence = 0, clipboardPending = null, pastePrepared = null;
  let runClipboard = null, runBinding = '', insertionPrepared = null, reviewedOperation = null;
  let reviewedSplitSelection = null;
  let appliedStatus = null;
  let historyIntent = null, quietHistoryModel = false;
  let durationScopeCache, durationPage = 0, durationFieldScope, durationFieldPage, spriteFieldsLocked = false;
  let focusedField = null;
  let indexedAction, tickIndex, indexError, timingMarks, pageStart = 0, displayedPage = '', displayedAction, focusTick = null;
  let disclosureScope, selectionCountCache;
  const collapsedElements = new Set(), tickButtons = new Map(), collapsedButtons = new Map(), disclosureButtons = new Map();
  const say = value => { status.textContent = value; appliedStatus = null; };
  const rangeIntervals = () => livePreview?.intervals || selection?.intervals || [];
  let endpointSelection = null;
  let endpointTimeLocked = false;
  const endpointActive = () => Boolean(endpointSelection && endpointSelection === selection && !multi.checked && selectedCurrent());
  const endpointDraft = () => draft?.kind === 'endpoint';
  const staleEndpointDraft = () => endpointDraft() && draft.stale === true;
  const propertyDraft = () => draft?.kind === 'offset' || draft?.kind === 'property' || endpointDraft();
  const flipDraft = () => draft?.kind === 'flip';
  const blendModeDraft = () => draft?.kind === 'blend-mode';
  const isolatedPropertyDraft = () => flipDraft() || blendModeDraft();
  const staleIsolatedPropertyDraft = () => isolatedPropertyDraft() && draft.stale === true;
  const durationDraft = () => draft?.kind === 'durations';
  let interpolationSelection = null;
  const interpolationDraft = () => draft?.kind === 'interpolation';
  const sampledDraft = channel => Boolean(draft?.sampledChannel && (!channel || draft.sampledChannel === channel));
  const staleSampledDraft = () => sampledDraft() && draft.stale === true;
  const nonSpriteDraft = () => propertyDraft() || isolatedPropertyDraft() || durationDraft() || interpolationDraft() || sampledDraft();
  let sampledSelection = null;
  const draftLabel = () => interpolationDraft() ? 'interpolation' : endpointDraft() ? 'authored endpoint' :
    durationDraft() ? 'duration' : flipDraft() ? 'Flip' : blendModeDraft() ? 'Blend mode' : propertyDraft() || sampledDraft() ? draft.kind : 'sprite';
  const enclosingDurationTools = () => durationTools.parentElement.closest('details');
  const durationFormOpen = () => durationTools.open && enclosingDurationTools()?.open !== false;
  const propertyKind = key => key === 'x' || key === 'y' ? 'offset' : 'property';
  function labelAction(button, label) {
    button.querySelector('[data-ikm-action-label]').textContent = label;
    button.setAttribute('aria-label', label);
    button.title = label;
  }
  const binding = () => {
    const { model, renderer } = api.state();
    return renderer ? { renderer, context: model.sourceReturnContext, sourceFingerprint: model.sourceFingerprint } : null;
  };
  function bindingKey({ model, renderer } = api.state()) {
    if (!renderer) return '';
    return JSON.stringify([model.sessionActiveOwnerDef, model.sessionActiveOwnerHash, model.uiOwnerHash,
      model.airPath, model.sffPath, model.sourceReturnContext,
      model.sourceFingerprint, renderer.token, renderer.renderer, renderer.lease]);
  }
  function previewContext() {
    const { action, model } = api.state(), exact = bindingKey();
    return { action, binding: model.sessionActiveOwnerDef && model.airPath && model.sffPath &&
      model.sourceReturnContext && model.sourceFingerprint ? exact : '' };
  }
  function previewRequestCurrent(request) {
    const { action, binding } = previewContext();
    return Boolean(request && request === previewConfiguration && request.action === action && request.binding === binding);
  }
  function previewRequest() {
    const { action, binding } = previewContext();
    if (!action?.frames.length || !binding) return null;
    if (previewRequestCurrent(previewConfiguration)) return previewConfiguration;
    try {
      previewConfiguration = { action, binding, plan: api.buildPreviewPlan(action) };
      return previewConfiguration;
    } catch {
      return null;
    }
  }
  function previewSetupBlocked() {
    return api.playbackRunning() || !mayNavigate(true) || api.busy() || Boolean(clipboardPending);
  }
  function syncPreviewOptions() {
    const { action, binding } = previewContext();
    if (action !== previewConfigurationAction || binding !== previewConfigurationBinding) {
      previewConfigurationAction = action;
      previewConfigurationBinding = binding;
      if (!previewRequestCurrent(previewConfiguration)) {
        previewConfiguration = null;
        previewScope.value = 'full';
        previewLoop.value = 'authored';
        previewStart.value = previewEnd.value = previewHold.value = '';
        previewSetupStatus.textContent = '';
        if (!api.playbackRunning()) api.clearPreviewPlan();
      }
    }
    const full = previewScope.value === 'full';
    previewRange.hidden = full;
    previewHoldControl.hidden = !full || action?.frames.at(-1)?.rawTime !== -1;
    const blocked = !binding || !action?.frames.length || !previewOptions.open || previewSetupBlocked();
    for (const field of [previewScope, previewLoop, previewStart, previewEnd, previewHold, previewArm]) field.disabled = blocked;
    renderPreviewProgress();
  }
  previewOptions.addEventListener('toggle', syncPreviewOptions);
  previewScope.addEventListener('change', syncPreviewOptions);
  previewArm.onclick = () => {
    const { action, binding } = previewContext();
    if (!action || !binding || !previewOptions.open || previewSetupBlocked()) return;
    const tick = field => field.value === '' ? NaN : field.valueAsNumber;
    const mode = previewLoop.value;
    const range = previewScope.value === 'range' ? { start: tick(previewStart), end: tick(previewEnd) } : null;
    const holdTicks = !range && action.frames.at(-1)?.rawTime === -1 && previewHold.value !== '' ? tick(previewHold) : null;
    try {
      const plan = api.buildPreviewPlan(action, { mode, range, holdTicks });
      api.clearPreviewPlan();
      previewConfiguration = { action, binding, plan };
      const scope = range ? 'Action ticks ' + range.start + '–' + range.end : 'Full Action';
      const hold = holdTicks === null ? '' : ' · Hold for ' + holdTicks + ' preview ticks';
      previewSetupStatus.textContent = 'Ready to play · ' + scope + ' · ' + previewLoop.selectedOptions[0].textContent + hold;
      renderPreviewProgress();
    } catch (error) {
      previewSetupStatus.textContent = error.message;
    }
  };
  function syncControls() {
    if (endpointDraft() && !endpointActive()) draft.stale = true;
    if (isolatedPropertyDraft() && (!active || !selectedCurrent() || draft.selection !== selection)) draft.stale = true;
    if (sampledDraft() && (!active || !selectedCurrent() || draft.selection !== selection)) draft.stale = true;
    syncPreviewOptions();
    const available = Boolean(selectionReady());
    const busy = applying || stepPending !== null;
    const hasFiniteTicks = Boolean(readIndex()?.finiteTicks);
    input.disabled = rangeStart.disabled = rangeEnd.disabled = addRange.disabled = busy || !hasFiniteTicks;
    if (!hasFiniteTicks) rangeStart.value = rangeEnd.value = '';
    previous.disabled = next.disabled = !available || busy || nonSpriteDraft() || endpointActive();
    review.hidden = durationDraft() || sampledDraft();
    revert.hidden = durationDraft() && durationFormOpen();
    review.disabled = !available || busy || !draft?.valid || staleEndpointDraft() || staleIsolatedPropertyDraft();
    revert.disabled = !draft || busy;
    const label = draftLabel();
    labelAction(review, interpolationDraft() ? 'Review incoming interpolation…' : endpointDraft() ? 'Review authored endpoint…' :
      draft?.kind === 'sprite' && interpolationSplitReviewAvailable() ? 'Review exact interpolation split…' : 'Review ' + label + ' edit…');
    labelAction(revert, 'Discard ' + label + ' draft');
    multi.disabled = busy || Boolean(livePreview);
    api.syncPlaybackControls(active ? rangePlaybackBlock() : '');
    clearRange.disabled = busy || !rangeIntervals().length;
    inspectFirst.hidden = !selectedCurrent() || !selection?.intervals || rangeReference;
    inspectFirst.disabled = busy || rangeAcceptance === 'pending' || Boolean(draft || api.hasCollisionDraft());
    if (beginCollision) beginCollision.disabled = api.collisionPreparePending() || collisionReferenceBlocked() || endpointActive();
    syncCollisionActions();
    syncClipboard();
    syncPropertyFields();
    syncDurationTools();
    renderWindow();
    renderInspector();
    syncSampledDisclosure();
  }
  function renderInspector() {
    const single = active && selectedCurrent() && !selection.intervals;
    if (!endpointActive() && !endpointDraft()) endpointSelection = null;
    inspector.hidden = !single;
    const nextSampledSelection = single ? selection : null;
    for (const form of Object.values(sampledForms)) {
      form.panel.hidden = true;
      if (sampledSelection !== nextSampledSelection) setSampledOpen(form, false);
    }
    sampledSelection = nextSampledSelection;
    if (!single) return;
    const { action } = api.state(), index = readIndex();
    const location = index && ticks.locateIndexedTick(index, selection.tick);
    const result = inspect.inspectTick(action, location);
    if (result.status) {
      inspectorSummary.textContent = result.status;
      inspectorBlocked.hidden = inspectorWarning.hidden = true;
      inspectorRows.replaceChildren();
      return;
    }
    const sampledValues = Object.fromEntries(Object.keys(sampledForms).map(channel => [channel, sampledBaseline(channel)]));
    for (const [channel, values] of Object.entries(sampledValues)) renderSampled(channel, values, result.duration);
    endpointScope.hidden = endpointStatus.hidden = api.propertyFieldsReadonly();
    endpointControl.checked = endpointActive();
    endpointControl.disabled = !canChooseEndpointScope();
    const first = selection.tick - location.offset, last = first + result.duration - 1;
    endpointStatus.textContent = staleEndpointDraft() ?
      'Discard the stale authored endpoint draft before editing this row again.' : endpointActive() ?
      'Editing the authored row for element ' + result.element + ', Action ticks ' + first + '–' + last +
        '. Review includes any affected neighboring spans. Turn off this scope to use other tick editing tools.' :
      'The selected tick can identify the whole authored row for Offset, Scale, Angle or Blend edits.';
    const prediction = !endpointActive() && !action.readOnly && inspect.predictTickEdits(action, index, location);
    const exactInterpolationReview = !endpointActive() && inspect.canReviewSpriteBoxSplit(action, index, location);
    const flipReview = !endpointActive() && inspect.interpolationFlipReview(action, index, location);
    const blendReview = !endpointActive() && inspect.interpolationBlendModeReview(action, index, location);
    inspectorWarning.hidden = !prediction || !(flipReview?.available || blendReview?.available || prediction.splitBlocked ||
      Object.values(prediction.channels).some(channel => !channel.allowed));
    const sampledNames = Object.keys(sampledForms).filter(channel => sampledValues[channel]).map(channel => sampledForms[channel].name);
    inspectorWarning.textContent = blendReview?.available ? ' · Check interpolation edits' :
      exactInterpolationReview ? (flipReview?.available ? ' · Check interpolation edits' : ' · Check interpolation split') :
      sampledNames.length ? ' · Check sampled ' + sampledNames[0] + (flipReview?.available ? ' or Flip' : '') :
        flipReview?.available ? ' · Review Flip' : ' · Edit blocked';
    const selectRange = blocked => 'turn on Select multiple ticks and select ticks ' + blocked.selectText + '.';
    inspectorBlocked.hidden = !prediction?.splitBlocked;
    const sampledAlternatives = [
      ...(blendReview?.available ? ['Use Transparency to review a Blend mode change at this tick.'] : []),
      ...sampledNames.map(name => 'Use Edit sampled ' + name + ' at this tick to review an exact split for ' + name + '.')
    ].join(' ');
    inspectorBlocked.textContent = inspectorBlocked.hidden ? '' : exactInterpolationReview || sampledAlternatives ?
      (sampledAlternatives ? sampledAlternatives + ' ' +
        (exactInterpolationReview ? 'Sprite and collision-box reviews can also check a split. ' : '') +
        'Other ordinary tick-property edits still need their interpolation coverage. ' :
        'A sprite or collision-box review can check whether an exact interpolation split preserves these samples. Other tick edits still need the original interpolation coverage. ') +
      'To avoid splitting this element, ' + selectRange(prediction.sprite) :
      prediction.sprite.reason + ' To avoid splitting this element, ' + selectRange(prediction.sprite) + ' Any property needing more ticks shows its own range below.';
    inspectorSummary.textContent = 'Tick ' + selection.tick + ' · element ' + result.element + ' · tick ' + (result.offset + 1) + ' of ' + result.duration +
      '. Source values and what the preview draws here. Read-only' + (draft ? '; the draft is not included.' : '.');
    const span = (className, text) => Object.assign(document.createElement('span'), { className, textContent: text });
    inspectorRows.replaceChildren(...result.channels.map(entry => {
      const row = document.createElement('div');
      row.setAttribute('role', 'listitem');
      row.dataset.channel = entry.channel;
      if (entry.interpolated) row.dataset.interpolated = '';
      const label = { offset: 'Offset', flip: 'Flip', scale: 'Scale', angle: 'Angle', blend: 'Blend' }[entry.channel];
      const why = Object.assign(document.createElement('div'), { className: 'inspect-why muted', textContent: entry.reason });
      row.append(span('inspect-label', label), 'Source ', span('inspect-source', entry.authored), ' → Preview ',
        span('inspect-preview', entry.sampled), why);
      const blocked = prediction && prediction.channels[entry.channel === 'flip' ? 'offset' : entry.channel];
      if (entry.channel === 'flip' && flipReview) {
        why.textContent += ' ' + (flipReview.available ?
          'Use the Flip field to review this tick. Review checks whether its sampled AIR placement and nearby ticks can be preserved.' : flipReview.reason);
      } else if (entry.channel === 'blend' && blendReview) {
        why.textContent += ' ' + (blendReview.available ?
          'Use Transparency to review a mode change. ' + (blendReview.sampled.mode === 'none' ?
            'From Normal, enter both source and destination alpha for a custom mode.' :
            'Custom values left blank keep the sampled alpha when changing between blend modes.') +
          (sampledValues.blend ? ' Use Edit sampled Blend to change alpha in the current mode.' : '') : blendReview.reason);
      } else if (blocked && !blocked.allowed && (!prediction.splitBlocked || blocked.selectText !== prediction.sprite.selectText)) {
        const sampled = sampledValues[entry.channel];
        const message = sampled ?
          'Use Edit sampled ' + label + ' at this tick for a one-tick review. To edit a range with the ordinary ' + label + ' tools, ' + selectRange(blocked) :
          prediction.splitBlocked ? label + ' needs a wider range. To edit it, ' + selectRange(blocked)
          : 'Edits here will be refused. ' + blocked.reason + ' To edit it, ' + selectRange(blocked);
        row.dataset.blocked = '';
        row.append(Object.assign(document.createElement('div'), { className: 'inspect-blocked', textContent: message }));
      }
      return row;
    }));
  }
  function interpolationSplitReviewAvailable() {
    if (!active || !selectedCurrent() || selection.intervals || endpointActive()) return false;
    const index = readIndex();
    if (!index) return false;
    const { action } = api.state(), location = ticks.locateIndexedTick(index, selection.tick);
    return inspect.canReviewSpriteBoxSplit(action, index, location);
  }
  function currentFlipReview() {
    if (!active || !selectedCurrent() || selection.intervals || endpointActive()) return null;
    const index = readIndex();
    return index && inspect.interpolationFlipReview(api.state().action, index, ticks.locateIndexedTick(index, selection.tick));
  }
  function currentBlendModeReview() {
    if (!active || !selectedCurrent() || selection.intervals || endpointActive()) return null;
    const index = readIndex();
    return index && inspect.interpolationBlendModeReview(api.state().action, index, ticks.locateIndexedTick(index, selection.tick));
  }
  function sampledBaseline(channel) {
    if (!active || !selectionReady() || selection.intervals || multi.checked || endpointActive() || api.propertyFieldsReadonly()) return null;
    const { action } = api.state(), index = readIndex();
    return index && sampledForms[channel].baseline(action, index, ticks.locateIndexedTick(index, selection.tick));
  }
  function sampledBusy(channel) {
    return applying || stepPending !== null || clipboardPending || livePreview || api.playbackRunning() ||
      api.busy() || api.hasCollisionDraft() || draft && !sampledDraft(channel) || staleSampledDraft();
  }
  function renderSampled(channel, values, duration) {
    if (!values) return;
    const form = sampledForms[channel], isScale = channel === 'scale', isAngle = channel === 'angle', staged = sampledDraft(channel);
    const isBlend = channel === 'blend';
    form.panel.hidden = false;
    form.toggle.disabled = sampledDraft() && !staged;
    const locked = Boolean(sampledBusy(channel));
    for (const [axis, field] of Object.entries(form.inputs)) {
      const value = staged && Object.hasOwn(draft.fields, axis) ? draft.fields[axis] : String(values[axis]);
      if (field.value !== value) field.value = value;
      field.disabled = locked;
    }
    form.review.disabled = locked || !staged || !draft.valid;
    form.discard.disabled = !staged || applying;
    const intro = isScale ? 'Starts from Preview Scale X and Y before H/V flips. Zero hides the sprite. Negative values reverse their axis. Only the axes you type are requested. ' :
      isAngle ? 'Starts from the sampled AIR Angle in degrees, before facing and drawing transforms. Interpolation follows the authored numbers without wrapping or choosing a shorter turn. ' :
      isBlend ? 'Starts from the exact preview alpha values before compositing. Only the lanes you type are requested. ' :
      'Starts from Preview X and Y. ';
    const mode = isBlend ? 'Blend mode stays ' + ({ add: 'Add', sub: 'Subtract', subadd: 'Subtract + add' }[values.mode]) + '. ' : '';
    form.status.textContent = mode + (staged && staleSampledDraft() ? 'Discard this stale draft and select the current tick again.' :
      staged && !draft.valid ? (isScale ? 'Enter a finite Scale number for each requested axis.' :
        isAngle ? 'Enter a finite Angle in degrees.' :
        isBlend ? 'Enter a whole number from 0 to 255 for each requested alpha lane.' :
        'Enter a whole number in the signed 32-bit range for each changed axis.') :
      intro + (duration === 1 ?
        'The selected element already spans one tick. Review checks whether an incoming element needs a split to keep its original samples.' :
        'Review checks whether the source split can preserve the other samples exactly.'));
  }
  function setSampledOpen(form, open) {
    form.form.hidden = !open;
    form.toggle.setAttribute('aria-expanded', String(open));
  }
  function syncSampledDisclosure() {
    if (!sampledDraft()) return;
    const { panel, form } = sampledForms[draft.sampledChannel];
    revert.hidden = !staleSampledDraft() && !panel.hidden && inspector.open && !form.hidden;
  }
  for (const [channel, form] of Object.entries(sampledForms)) {
    const isOffset = channel === 'offset', isBlend = channel === 'blend';
    for (const [axis, field] of Object.entries(form.inputs)) field.addEventListener('input', () => {
      const sampled = sampledBaseline(channel);
      if (!sampled || sampledBusy(channel)) { syncControls(); return; }
      const text = field.value.trim(), value = Number(text);
      const fields = { ...draft?.fields, [axis]: text };
      // An explicit decimal equal to Maker's value can still change the native reading.
      if (isOffset && text !== '' && value === sampled[axis]) delete fields[axis];
      const entries = Object.entries(fields);
      const valid = entries.every(([key, raw]) => isBlend ? /^\d+$/.test(raw) && Number(raw) <= 255 : validPropertyValue(key, raw) &&
        (!isOffset || (Number(raw) >= -2147483648 && Number(raw) <= 2147483647)));
      draft = entries.length ? { kind: 'sampled ' + form.name, sampledChannel: channel, selection, context: binding()?.context, fields, valid,
        requested: valid ? Object.fromEntries(entries.map(([key, raw]) => [key, Number(raw)])) : null } : null;
      syncControls();
    });
    form.review.onclick = () => {
      if (!sampledBaseline(channel) || sampledBusy(channel) || !sampledDraft(channel) || !draft.valid) return;
      submit({ kind: channel + '-sampled-split', fields: Object.freeze({ ...draft.requested }) });
    };
    form.discard.onclick = () => { if (sampledDraft(channel) && !applying) discardDraft(); };
    form.toggle.onclick = () => {
      const open = form.form.hidden;
      for (const item of Object.values(sampledForms)) setSampledOpen(item, item === form && open);
      syncSampledDisclosure();
    };
  }
  inspector.addEventListener('toggle', syncSampledDisclosure);
  function canChooseEndpointScope() {
    return active && !multi.checked && selectionReady() && !selection.intervals && !draft && !applying &&
      stepPending === null && !clipboardPending && !livePreview && !api.playbackRunning() &&
      !api.busy() && !api.hasCollisionDraft() && !api.propertyFieldsReadonly();
  }
  endpointControl.onchange = () => {
    if (!canChooseEndpointScope()) { endpointControl.checked = endpointActive(); return; }
    cancelHistoryTick();
    endpointSelection = endpointControl.checked ? selection : null;
    syncControls();
  };
  function announce(current = selection) {
    if (!current && (quietHistoryModel || historyIntent)) return;
    const exact = binding();
    if (exact) api.post({ type: 'airTickSelection', ...exact, selection: current, active,
      ...(current?.intervals ? { referenceFrame: rangeFrame } : {}) });
  }
  function frameSelected() {
    if (quietHistoryModel || historyIntent) return;
    const exact = binding(), { action, frameIndex } = api.state();
    if (exact && action) api.post({ type: 'airTickFrameSelected', ...exact, action: action.number, frameIndex });
  }
  function syncSpriteFields(group, index) {
    for (const [field, value] of spriteFields.map((field, i) => [field, i % 2 ? index : group])) field.value = value;
  }
  function restoreSpriteFields() {
    const { action, frameIndex } = api.state(), frame = action?.frames[frameIndex];
    if (frame) syncSpriteFields(String(frame.group), String(frame.index));
  }
  function syncPropertyFields(restore = false) {
    if (!active && !restore) return;
    const endpoint = endpointActive();
    if (endpoint || endpointTimeLocked) {
      endpointTimeLocked = endpoint;
      for (const field of timeFields) field.disabled = endpoint || api.propertyFieldsReadonly();
    }
    const lockSprite = Boolean(livePreview) || durationDraft() || interpolationDraft() || sampledDraft() || isolatedPropertyDraft() || endpoint;
    if (lockSprite || spriteFieldsLocked) {
      spriteFieldsLocked = lockSprite;
      for (const field of spriteFields) field.disabled = lockSprite || api.propertyFieldsReadonly();
    }
    const { action, frameIndex } = api.state(), frame = action?.frames[frameIndex];
    const values = (propertyDraft() || flipDraft()) && selectedCurrent() ? draft.fields : {};
    const flipReview = currentFlipReview();
    const blendReview = currentBlendModeReview();
    const disabled = api.propertyFieldsReadonly() || (active && (!selectionReady() || applying || stepPending !== null ||
      staleEndpointDraft() || staleIsolatedPropertyDraft() || draft && !propertyDraft() && !isolatedPropertyDraft() || api.busy()));
    for (const { key, fields } of propertyFields) {
      const lock = disabled || (active && (key === 'flags' && (endpoint || Boolean(flipReview && draft && !flipDraft())) ||
        flipDraft() && key !== 'flags' || blendModeDraft() && key !== 'blend' ||
        key === 'blend' && Boolean(blendReview && draft && !blendModeDraft()) ||
        propertyDraft() && draft.kind !== (endpoint ? 'endpoint' : propertyKind(key))));
      const value = Object.hasOwn(values, key) ? values[key] : String(frame?.[key] ?? '');
      if (key === 'blend') {
        transparency.disabled = lock;
        rightBlend.disabled = lock || Boolean(blendReview);
        rightBlend.title = blendReview ? 'Use Transparency to review a Blend mode change at this tick.' : '';
        const valid = typeof value === 'string' && validPropertyValue(key, value);
        const stagedMode = blendModeDraft() && selectedCurrent() && !draft.stale;
        if (stagedMode) {
          transparency.value = draft.option;
          get('timelineBlendRaw').hidden = true;
          for (const [index, input] of blendInputs.entries()) {
            if (input.value !== draft.lanes[index]) input.value = draft.lanes[index];
          }
        } else if (!Object.hasOwn(values, key) || valid) api.syncBlend(value);
        if (value !== null && rightBlend.value !== value) rightBlend.value = value;
        const custom = Boolean(api.customBlendPrefix(transparency.value));
        for (const [index, input] of blendInputs.entries()) {
          input.disabled = lock || !custom || Boolean(blendReview && !stagedMode);
          input.max = blendReview ? '255' : '256';
          input.placeholder = stagedMode && custom && draft.baseline.mode !== 'none' ? String(index ? draft.baseline.dst : draft.baseline.src) : '';
        }
      } else {
        for (const field of fields) {
          let displayed = value;
          if (field === flipSelect && active) {
            displayed = value.toUpperCase() === 'VH' ? 'HV' : value.toUpperCase();
            const oldRaw = flipSelect.querySelector('[data-air-authored-flip]');
            if (oldRaw && oldRaw.value !== displayed) oldRaw.remove();
            if (!flipSelect.querySelector('[data-air-authored-flip]') && !Array.from(flipSelect.options).some(option => option.value === displayed)) {
              const option = document.createElement('option');
              option.dataset.airAuthoredFlip = '';
              option.value = displayed;
              option.textContent = 'Authored: ' + value;
              option.disabled = true;
              flipSelect.append(option);
            }
          } else if (field === flipSelect) flipSelect.querySelector('[data-air-authored-flip]')?.remove();
          if (field.value !== displayed) field.value = displayed;
          field.disabled = lock;
        }
      }
    }
    useField.hidden = !active || !selection?.intervals || !focusedField || !selectedCurrent();
    useField.disabled = disabled || Boolean(focusedField?.field.disabled);
    if (focusedField) {
      labelAction(useField, 'Use ' + focusedField.label + ' for selected ticks');
    }
  }
  function selectedCurrent() {
    const { action, frameIndex } = api.state();
    return selection && selection.action === action?.number && (selection.intervals ? rangeFrame : selection.frameIndex) === frameIndex &&
      selectionBinding && selectionBinding === bindingKey();
  }
  function selectionReady() {
    return selectedCurrent() && (!selection.intervals || rangeAcceptance === 'accepted');
  }
  function previewBinding() {
    return active && selectedCurrent() ? selectionBinding : '';
  }
  function canRetainHistoryTick() {
    return active && !multi.checked && !draft && !applying && stepPending === null && !clipboardPending &&
      !livePreview && !endpointActive() && !api.playbackRunning() && !api.hasCollisionDraft() && !api.busy() &&
      !api.propertyFieldsReadonly();
  }
  function cancelHistoryTick() {
    historyIntent = null;
  }
  function captureHistoryTick(history, next) {
    if (typeof history?.visible !== 'boolean' || !['undo', 'redo'].includes(history.direction) || !canRetainHistoryTick()) return;
    const prior = historyIntent || (selectedCurrent() && !selection.intervals &&
      { tick: selection.tick, action: selection.action, binding: selectionBinding });
    if (!prior || prior.binding !== bindingKey()) return;
    const { model, renderer } = api.state();
    const previousFingerprint = model.sourceFingerprint;
    if (!previousFingerprint || history.previousFingerprint !== previousFingerprint ||
        !next.sourceFingerprint || next.sourceFingerprint === previousFingerprint ||
        bindingKey({ model: { ...next, sourceFingerprint: previousFingerprint }, renderer }) !== prior.binding) return;
    return { tick: prior.tick, action: prior.action, binding: bindingKey({ model: next, renderer }),
      context: next.sourceReturnContext, sourceFingerprint: next.sourceFingerprint };
  }
  function applyHistoryModel(history, next, apply) {
    const { renderer } = api.state();
    const unchanged = !history && historyIntent && historyIntent.binding === bindingKey({ model: next, renderer });
    const intent = unchanged ? historyIntent : captureHistoryTick(history, next);
    // Hold the candidate locally while applyModel performs its own frame and Action updates.
    historyIntent = null;
    quietHistoryModel = Boolean(intent && (unchanged || history?.visible === false));
    try { apply(); }
    finally { quietHistoryModel = false; }
    const { action } = api.state();
    if (!intent || action?.number !== intent.action || action.readOnly || bindingKey() !== intent.binding) return;
    if (history?.visible === true) restoreHistoryTick(intent);
    else historyIntent = intent;
  }
  function restoreHistoryTick(intent) {
    if (!intent || selection || !canRetainHistoryTick() || bindingKey() !== intent.binding) return;
    const { action } = api.state();
    if (action?.number !== intent.action) return;
    const index = readIndex();
    const location = index && ticks.locateIndexedTick(index, intent.tick);
    if (location) activateTick(action, intent.tick, location);
  }
  function acceptHistoryTickReady(message) {
    const intent = historyIntent;
    if (!intent || message.context !== intent.context || message.sourceFingerprint !== intent.sourceFingerprint) return;
    historyIntent = null;
    restoreHistoryTick(intent);
  }
  function sync() {
    if (!active) { syncPreviewOptions(); return; }
    if (livePreview && !previewCurrent()) {
      stopPlayback('The AIR source, owner, or Action changed. Select a finite tick to edit.');
      return;
    }
    if (appliedStatus && (appliedStatus.binding !== bindingKey() || appliedStatus.action !== api.state().action?.number)) {
      say(readIndex()?.finiteTicks ? 'Select finite ticks to edit.' : '');
    }
    if (selection && !selectedCurrent() && !applying) {
      if (draft || api.hasCollisionDraft()) say('The AIR source, owner, or selection changed. Discard the old draft and reselect the tick.');
      else {
        selection = null;
        focusedField = null;
        rangeAcceptance = '';
        input.value = '';
        announce();
        say('Select finite ticks to edit.');
      }
    }
    if (draft?.kind === 'sprite' && selectedCurrent()) syncSpriteFields(draft.groupText, draft.indexText);
    else if (draft?.kind === 'sprite') restoreSpriteFields();
    syncControls();
  }
  function rendererConfirmed() {
    if (!active || applying) return;
    if (historyIntent && historyIntent.binding !== bindingKey()) cancelHistoryTick();
    sync();
    if (livePreview) return;
    if (!selectedCurrent() || !selection.intervals) announce(selectedCurrent() ? selection : null);
  }
  function mayNavigate(silent = false) {
    if (!active || !draft && !applying && stepPending === null) return true;
    if (!silent) say('Finish or discard the current tick draft before moving to another element.');
    return false;
  }
  function readIndex() {
    const { action } = api.state();
    const scope = bindingKey() + ':' + (action?.number ?? '');
    if (scope !== disclosureScope) {
      disclosureScope = scope;
      collapsedElements.clear();
      displayedPage = '';
      focusTick = null;
      selectionCountCache = null;
    }
    if (indexedAction !== action || !tickIndex && !indexError) {
      if (indexedAction?.number !== action?.number) pageStart = 0;
      indexedAction = action;
      try {
        tickIndex = action ? ticks.buildTickIndex(action) : null;
        timingMarks = tickIndex && indexTimingMarks(action, tickIndex);
        indexError = '';
      } catch (error) { tickIndex = timingMarks = null; indexError = error.message; }
    }
    return tickIndex;
  }
  function indexTimingMarks(action, index) {
    const marks = new Map(), loopCounts = new Map();
    for (const frameIndex of action.loopMarkers || []) loopCounts.set(frameIndex, (loopCounts.get(frameIndex) || 0) + 1);
    let tick = 0;
    for (let i = 0; i <= (index.heldFrameIndex ?? action.frames.length - 1); i++) {
      const { rawTime, interpolate } = action.frames[i], loopCount = loopCounts.get(i) || 0;
      if (rawTime <= 0 || loopCount || interpolate?.length) {
        const mark = marks.get(tick) || { loopCount: 0, zeroCount: 0, interpolationCount: 0, channels: new Set() };
        if (loopCount) {
          mark.loopCount += loopCount;
          mark.loopElement ??= i + 1;
          if (action.loopStart === i) mark.effectiveLoop = i + 1;
        }
        if (rawTime === 0) {
          mark.zeroCount++;
          mark.firstZero ??= i + 1;
          mark.lastZero = i + 1;
        }
        if (rawTime === -1) mark.hold = i + 1;
        if (interpolate?.length) {
          mark.interpolationCount++;
          mark.interpolationElement ??= i + 1;
          for (const channel of interpolate) mark.channels.add(channel);
        }
        marks.set(tick, mark);
      }
      if (rawTime > 0) tick += rawTime;
    }
    return marks;
  }
  function renderBand({ spans, count }, slots) {
    band.replaceChildren();
    const descriptions = [];
    for (const { frameIndex, start, duration, visibleStart, visibleEndExclusive } of spans) {
      const span = document.createElement('span');
      span.className = 'air-tick-span';
      span.textContent = 'Element ' + (frameIndex + 1);
      span.title = span.textContent + ' · ' + duration + (duration === 1 ? ' tick' : ' ticks') + ' · starts at ' + start;
      if (visibleStart === start) span.dataset.boundary = '';
      span.style.left = (visibleStart - pageStart) / slots * 100 + '%';
      span.style.width = (visibleEndExclusive - visibleStart) / slots * 100 + '%';
      band.append(span);
      descriptions.push(span.title);
    }
    for (let offset = 0; offset <= count; offset++) {
      const tick = pageStart + offset, mark = timingMarks?.get(tick);
      if (!mark) continue;
      const visible = [], details = [];
      if (mark.loopCount) {
        visible.push('L');
        details.push(mark.loopCount === 1 ? 'LoopStart on element ' + mark.loopElement :
          mark.loopCount + ' LoopStart markers' + (mark.effectiveLoop ? ', effective on element ' + mark.effectiveLoop : ''));
      }
      if (mark.interpolationCount) {
        visible.push('I');
        details.push('Interpolate ' + [...mark.channels].join(', ') + ' into ' +
          (mark.interpolationCount === 1 ? 'element ' + mark.interpolationElement : mark.interpolationCount + ' elements'));
      }
      if (mark.zeroCount) {
        visible.push('0');
        details.push(mark.zeroCount === 1 ? 'Zero-duration element ' + mark.firstZero :
          mark.zeroCount + ' zero-duration elements (' + mark.firstZero + '–' + mark.lastZero + ')');
      }
      if (mark.hold) { visible.push('∞'); details.push('Hold on element ' + mark.hold); }
      const marker = document.createElement('span');
      marker.className = 'air-tick-mark';
      marker.textContent = visible.join(' ');
      marker.title = 'Tick ' + tick + ': ' + details.join('; ');
      if (offset === 0 || offset === slots) marker.dataset.edge = offset === 0 ? 'start' : 'end';
      marker.style.left = (slots ? offset / slots * 100 : 0) + '%';
      band.append(marker);
      descriptions.push(marker.title);
    }
    band.hidden = !descriptions.length;
    band.setAttribute('aria-label', 'Authored timing' + (descriptions.length ? ': ' + descriptions.join('. ') : ''));
  }
  function moveWindow(tick) { pageStart = tick - tick % tickPageSize; }
  const windowBusy = () => applying || stepPending !== null;
  function setCollapsed(frameIndex, collapsed) {
    if (collapsed === collapsedElements.has(frameIndex)) return false;
    if (collapsed) collapsedElements.add(frameIndex);
    else collapsedElements.delete(frameIndex);
    displayedPage = '';
    return true;
  }
  function toggleElement(frameIndex) {
    if (windowBusy()) return;
    setCollapsed(frameIndex, !collapsedElements.has(frameIndex));
    renderWindow();
  }
  function tickLabel(tick, { frameIndex, offset }) {
    return `Action tick ${tick} · Element ${frameIndex + 1} · Local tick ${offset} (0-based)`;
  }
  function selectedBefore(limit, intervals, prefixes) {
    let low = 0, high = intervals.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (intervals[middle][0] < limit) low = middle + 1;
      else high = middle;
    }
    if (!low) return 0;
    const [first, last] = intervals[low - 1];
    return prefixes[low - 1] + Math.min(limit - first, last - first + 1);
  }
  function selectedInElement(current, { start, endExclusive }) {
    if (!current) return 0;
    if (!current.intervals) return Number(current.tick >= start && current.tick < endExclusive);
    if (selectionCountCache?.selection !== current) {
      const prefixes = [];
      let total = 0;
      for (const [first, last] of current.intervals) {
        prefixes.push(total);
        total += last - first + 1;
      }
      selectionCountCache = { selection: current, prefixes };
    }
    const { prefixes } = selectionCountCache;
    return selectedBefore(endExclusive, current.intervals, prefixes) - selectedBefore(start, current.intervals, prefixes);
  }
  function renderWindowChoices({ spans, cells: choices }, slots) {
    cells.replaceChildren();
    elementControls.replaceChildren();
    scale.style.setProperty('--air-tick-cell-count', String(Math.max(1, slots)));
    tickButtons.clear();
    collapsedButtons.clear();
    disclosureButtons.clear();
    for (const span of spans) {
      const { frameIndex, duration, visibleStart, visibleEndExclusive, continuedBefore, continuedAfter } = span;
      const collapsed = collapsedElements.has(frameIndex), button = document.createElement('button');
      const element = 'Element ' + (frameIndex + 1);
      const label = document.createElement('span');
      label.dataset.ikmActionLabel = '';
      label.textContent = (collapsed ? '▸ ' : '▾ ') + element + (continuedBefore || continuedAfter ? ' …' : '');
      button.type = 'button';
      button.dataset.frameIndex = String(frameIndex);
      button.dataset.ikmActionIcon = collapsed ? '▸' : '▾';
      button.style.gridColumn = 'span ' + (visibleEndExclusive - visibleStart);
      button.setAttribute('aria-expanded', String(!collapsed));
      const caption = `${collapsed ? 'Expand' : 'Collapse'} ticks for ${element}`;
      const segment = `Showing Action ticks ${visibleStart}–${visibleEndExclusive - 1} of this ${duration}-tick element.` +
        (continuedBefore ? ' Continues from the previous page.' : '') + (continuedAfter ? ' Continues on the next page.' : '');
      button.setAttribute('aria-label', caption);
      button.setAttribute('aria-description', segment);
      button.title = caption + '. ' + segment;
      button.onclick = () => toggleElement(frameIndex);
      button.append(label);
      elementControls.append(button);
      disclosureButtons.set(frameIndex, button);
    }
    elementControls.hidden = !spans.length;
    for (const choice of choices) {
      const { frameIndex, tick, span } = choice, button = document.createElement('button');
      button.type = 'button';
      button.dataset.tick = String(tick);
      button.dataset.frameIndex = String(frameIndex);
      if (choice.kind === 'collapsed') {
        button.dataset.collapsedThrough = String(choice.endExclusive - 1);
        button.style.gridColumn = 'span ' + span;
        button.setAttribute('aria-expanded', 'false');
        button.onclick = () => toggleElement(frameIndex);
        collapsedButtons.set(frameIndex, button);
      } else {
        button.textContent = String(tick);
        button.title = tickLabel(tick, choice);
        button.setAttribute('aria-label', 'Tick ' + tick);
        button.setAttribute('aria-description', button.title);
        button.onclick = () => {
          if (multi.checked) updateRanges((index, intervals) => ticks.toggleTick(intervals, tick, index));
          else { input.value = String(tick); chooseTick(); }
        };
        tickButtons.set(tick, button);
      }
      cells.append(button);
    }
  }
  function setTickPosition(text) {
    if (tickPosition.textContent !== text) tickPosition.textContent = tickPosition.title = text;
  }
  function previewProgressText(point = api.previewProgress()) {
    if (!point) return '';
    const phase = point.phase === 'repeat' ? 'Repeat ' + point.repeatOrdinal : 'Initial';
    const elapsed = phase + ' · Preview tick ' + Math.floor(point.previewElapsed);
    return point.ended ? 'Finished · ' + elapsed : elapsed;
  }
  function previewHoldText(point) {
    if (point?.holdElapsed == null) return '';
    const plan = previewConfiguration?.plan;
    const limit = plan ? plan.endExclusive - plan.holdStart : Infinity;
    return ' · Hold tick ' + Math.floor(point.holdElapsed) +
      (Number.isFinite(limit) ? ' of ' + limit : ' (unlimited)');
  }
  function renderPreviewProgress() {
    const point = api.previewProgress();
    const timing = point && (point.holdElapsed !== null ? previewHoldText(point) :
      point.actionTick === null ? ' · No finite ticks' : ' · Action tick ' + point.actionTick +
        ' · Element ' + (point.index + 1) + ' · Local tick ' + Math.floor(point.offset));
    const text = point ? previewProgressText(point) + timing : '';
    if (previewProgress.textContent !== text) previewProgress.textContent = previewProgress.title = text;
  }
  function setPlayheadPosition(label) {
    const { action, frameIndex } = api.state();
    const index = tickIndex;
    const tick = index && ticks.displayedActionTick(index, frameIndex, api.playheadElapsed());
    const location = index && ticks.locateIndexedTick(index, tick);
    const point = api.previewProgress(), phase = previewProgressText(point);
    const suffix = phase ? ' · ' + phase : '';
    if (location) {
      setTickPosition(label + ' · ' + tickLabel(tick, location) + suffix);
    } else {
      const held = action?.frames[frameIndex]?.rawTime === -1;
      const hold = previewHoldText(point);
      setTickPosition(label + ' · Element ' + (frameIndex + 1) + (held ? ' · Hold (−1)' + hold : ' · Outside finite edit ticks') + suffix);
    }
  }
  function renderPlaybackPosition() {
    renderPreviewProgress();
    if (livePreview) setPlayheadPosition('Playing');
  }
  function syncTickPosition(gridFocused = tickButtons.get(focusTick) === document.activeElement) {
    if (livePreview) { renderPlaybackPosition(); return; }
    const current = selectedCurrent() ? selection : null;
    if (!gridFocused && current?.intervals) { setPlayheadPosition(api.previewProgress() ? 'Paused' : 'Displayed'); return; }
    const selected = current && !current.intervals;
    const tick = gridFocused ? focusTick : selected ? selection.tick : null;
    const location = tick === null || !tickIndex ? null : ticks.locateIndexedTick(tickIndex, tick);
    const phase = gridFocused ? '' : previewProgressText();
    const text = location ? (gridFocused ? 'Focused ' : 'Selected ') + tickLabel(tick, location) + (phase ? ' · ' + phase : '') :
      phase ? phase : tickIndex?.finiteTicks ? 'Action and local tick numbers start at 0.' : '';
    setTickPosition(text);
  }
  function renderWindow() {
    if (!active) return;
    const index = readIndex(), finite = index?.finiteTicks || 0;
    tickBack.disabled = tickNext.disabled = !canStepTick(index);
    tickStepHint.hidden = !multi.checked;
    const focused = document.activeElement;
    const restoreFocus = cells.contains(focused);
    const restoreDisclosure = elementControls.contains(focused) ? Number(focused.dataset.frameIndex) : null;
    if (pageStart >= finite) moveWindow(Math.max(finite - 1, 0));
    const slots = Math.min(tickPageSize, finite);
    const count = Math.min(slots, finite - pageStart);
    windowBack.disabled = !pageStart;
    windowNext.disabled = finite - pageStart <= tickPageSize;
    const windowLabel = count ? 'Ticks ' + pageStart + '–' + (pageStart + count - 1) + ' of ' + finite : indexError || 'No finite ticks';
    if (windowStatus.textContent !== windowLabel) windowStatus.textContent = windowLabel;
    const page = pageStart + ':' + count + ':' + slots;
    if (displayedPage !== page || displayedAction !== indexedAction) {
      const layout = index ? ticks.windowCells(index, pageStart, count, collapsedElements) : { count: 0, spans: [], cells: [] };
      renderBand(layout, slots);
      renderWindowChoices(layout, slots);
      displayedAction = indexedAction;
      displayedPage = page;
    }
    focusTick = count ? Math.max(pageStart, Math.min(pageStart + count - 1, focusTick ?? pageStart)) : null;
    const current = livePreview?.intervals ? livePreview : selectedCurrent() ? selection : null;
    const intervals = current?.intervals || [];
    let interval = 0, upper = intervals.length;
    while (interval < upper) {
      const middle = interval + Math.floor((upper - interval) / 2);
      if (intervals[middle][1] < pageStart) interval = middle + 1;
      else upper = middle;
    }
    const focusLocation = focusTick === null ? null : ticks.locateIndexedTick(index, focusTick);
    const focusTarget = tickButtons.get(focusTick) || collapsedButtons.get(focusLocation?.frameIndex);
    for (const [tick, button] of tickButtons) {
      while (intervals[interval]?.[1] < tick) interval++;
      button.setAttribute('aria-pressed', String(current?.tick === tick || intervals[interval]?.[0] <= tick));
      button.disabled = windowBusy();
      button.tabIndex = button === focusTarget ? 0 : -1;
    }
    for (const [frameIndex, button] of collapsedButtons) {
      const from = Number(button.dataset.tick), location = ticks.locateIndexedTick(index, from);
      const selected = selectedInElement(current, { start: location.start, endExclusive: location.start + location.duration });
      const caption = 'Expand ticks for Element ' + (frameIndex + 1);
      const label = `${caption}. ${selected} selected in the whole ${location.duration}-tick element.`;
      const pageText = `This page shows Action ticks ${from}–${button.dataset.collapsedThrough}.`;
      button.title = label + ' ' + pageText;
      button.setAttribute('aria-label', label);
      button.setAttribute('aria-description', pageText);
      button.toggleAttribute('data-selected-count', selected > 0);
      const text = '▸ ' + (selected ? selected + ' selected' : 'Element ' + (frameIndex + 1));
      if (button.textContent !== text) button.textContent = text;
      button.disabled = windowBusy();
      button.tabIndex = button === focusTarget ? 0 : -1;
    }
    for (const button of disclosureButtons.values()) button.disabled = windowBusy();
    if (restoreFocus) {
      if (focusTarget && !focusTarget.disabled) {
        focusTarget.focus({ preventScroll: true });
        revealTickControl(focusTarget);
      }
      else tickWindow.focus({ preventScroll: true });
    } else if (restoreDisclosure !== null && !elementControls.contains(document.activeElement)) {
      const target = disclosureButtons.get(restoreDisclosure);
      (target && !target.disabled ? target : tickWindow).focus({ preventScroll: true });
    }
    syncTickPosition();
  }
  function revealTickControl(control) {
    const view = scaleScroll.getBoundingClientRect(), item = control.getBoundingClientRect();
    if (item.left < view.left) scaleScroll.scrollLeft += item.left - view.left;
    else if (item.right > view.right) scaleScroll.scrollLeft += Math.min(item.left - view.left, item.right - view.right);
  }
  function updateRanges(update) {
    if (!active || !multi.checked || !mayNavigate() || api.busy()) {
      say('Finish or discard the current frame or collision draft before changing selected ticks.');
      return;
    }
    const { action, frameIndex } = api.state(), index = readIndex();
    if (livePreview && !previewCurrent()) {
      stopPlayback('The AIR source, owner, or Action changed. Reselect ticks in the current source.');
      return;
    }
    if (!action || action.readOnly || !index || !binding()) {
      say(indexError || 'Wait for the exact editable AIR Viewer binding.');
      return;
    }
    if (!index.finiteTicks) { say('No finite ticks'); return; }
    try {
      const intervals = update(index, rangeIntervals());
      const playing = Boolean(livePreview);
      livePreview = null;
      claimRanges(intervals, action, frameIndex, index, { confirmFrame: true, announceEmpty: !playing });
      if (playing && !intervals.length) say('Playback paused. Select ticks or add an inclusive range.');
    } catch (error) { say(error.message); }
  }
  function claimRanges(intervals, action, frameIndex, index, { confirmFrame = false, announceEmpty = true } = {}) {
    selection = intervals.length ? { id: ++sequence, action: action.number, intervals } : null;
    focusedField = null;
    selectionBinding = bindingKey();
    rangeFrame = frameIndex;
    const span = index.segments.find(segment => segment.frameIndex === frameIndex);
    rangeReference = Boolean(span && intervals.some(([first, last]) => first < span.endExclusive && last >= span.start));
    rangeAcceptance = selection ? 'pending' : '';
    api.pause();
    // A preview or Undo can display a frame before the host records it.
    if (selection && confirmFrame) frameSelected();
    if (selection || announceEmpty) announce();
    say(selection ? 'Checking the selected ticks with the AIR Viewer…' : 'Select ticks or add an inclusive range.');
    syncControls();
  }
  function showAcceptedRange() {
    const { intervals } = selection;
    const count = intervals.reduce((total, [first, last]) => total + (last - first + 1), 0);
    const guidance = rangeReference ? ' Choose a sprite, change frame properties, or edit CLSN boxes.' : ' Choose a sprite or change frame properties. Inspect the first selected tick to edit CLSN boxes.';
    say(count + ' selected tick(s) in ' + intervals.length + ' range(s).' + guidance);
  }
  inspectFirst.onclick = () => {
    if (!selectedCurrent() || !selection.intervals || !mayNavigate() || api.busy()) {
      say('Finish or discard the current draft before inspecting another tick.');
      return;
    }
    const { action } = api.state(), index = readIndex(), intervals = selection.intervals;
    const first = intervals[0][0], location = index && ticks.locateIndexedTick(index, first);
    if (!location || !api.seekSelectedTick(location)) return;
    moveWindow(first);
    claimRanges(intervals, action, location.frameIndex, index);
  };
  multi.addEventListener('change', () => {
    if (livePreview || !mayNavigate() || api.busy()) {
      multi.checked = !multi.checked;
      if (livePreview) return;
      say('Finish or discard the draft before changing tick selection.');
      return;
    }
    cancelHistoryTick();
    selection = null;
    rangeAcceptance = '';
    input.value = '';
    get('airSingleTickInput').hidden = multi.checked;
    rangeInput.hidden = !multi.checked;
    announce();
    say(multi.checked ? 'Select ticks or add an inclusive range. Ticks start at 0.' : 'Select one finite tick.');
    syncControls();
  });
  addRange.onclick = () => updateRanges((index, existing) => {
    if (!rangeStart.value || !rangeEnd.value) throw new Error('Enter both ends of the inclusive tick range.');
    const start = Number(rangeStart.value), end = Number(rangeEnd.value);
    const intervals = ticks.canonicalTickIntervals([...existing, [start, end]], index);
    moveWindow(start);
    return intervals;
  });
  for (const field of [rangeStart, rangeEnd]) field.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); addRange.click(); }
  });
  clearRange.onclick = () => updateRanges(() => []);
  windowBack.onclick = () => {
    pageStart = Math.max(0, pageStart - tickPageSize);
    focusTick = null;
    scaleScroll.scrollLeft = 0;
    renderWindow();
  };
  windowNext.onclick = () => {
    if (windowNext.disabled) return;
    pageStart += tickPageSize;
    focusTick = null;
    scaleScroll.scrollLeft = 0;
    renderWindow();
  };
  zoom.onchange = () => {
    const size = Number(zoom.value);
    if (!active || size === tickPageSize || !ticks.TICK_ZOOM_LEVELS.includes(size)) return;
    const index = readIndex();
    const anchor = focusTick ?? pageStart;
    tickPageSize = size;
    moveWindow(anchor);
    renderWindow();
    const location = index && ticks.locateIndexedTick(index, anchor);
    const control = tickButtons.get(anchor) || collapsedButtons.get(location?.frameIndex);
    if (control) revealTickControl(control);
  };
  tickBack.onclick = () => stepTick(-1);
  tickNext.onclick = () => stepTick(1);
  function canStepTick(index) {
    const { action, frameIndex, model } = api.state();
    return active && !multi.checked && Boolean(index?.finiteTicks && action?.frames[frameIndex] && !api.propertyFieldsReadonly() &&
      model.sessionActiveOwnerDef && model.sffPath && binding() && mayNavigate(true) && !api.busy());
  }
  function stepTick(direction) {
    const index = readIndex();
    if (!canStepTick(index)) return;
    const { action, frameIndex } = api.state();
    const tick = ticks.adjacentActionTick(index, frameIndex, api.playheadElapsed(), direction);
    if (tick === null) {
      say(index.heldFrameIndex !== null && frameIndex > index.heldFrameIndex
        ? 'The displayed element is beyond the finite Action tick prefix.'
        : 'There is no ' + (direction < 0 ? 'earlier' : 'later') + ' finite Action tick.');
      return;
    }
    activateTick(action, tick, ticks.locateIndexedTick(index, tick));
  }
  cells.addEventListener('focusin', event => {
    if (event.target.parentElement !== cells) return;
    const start = Number(event.target.dataset.tick);
    const through = Number(event.target.dataset.collapsedThrough ?? start);
    if (focusTick === null || focusTick < start || focusTick > through) focusTick = start;
    for (const cell of cells.children) cell.tabIndex = cell === event.target ? 0 : -1;
    syncTickPosition();
  });
  cells.addEventListener('focusout', event => {
    if (!cells.contains(event.relatedTarget)) syncTickPosition(false);
  });
  cells.addEventListener('keydown', event => {
    if (event.target.parentElement !== cells || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const index = readIndex(), tick = focusTick ?? Number(event.target.dataset.tick), last = (index?.finiteTicks ?? 0) - 1;
    const next = { ArrowLeft: tick - 1, ArrowRight: tick + 1, Home: 0, End: last,
      PageUp: tick - tickPageSize, PageDown: tick + Math.min(tickPageSize, last - tick) }[event.key];
    if (typeof next !== 'number' || last < 0) return;
    event.preventDefault();
    event.stopPropagation();
    if (windowBusy()) return;
    focusTick = Math.max(0, Math.min(last, next));
    setCollapsed(ticks.locateIndexedTick(index, focusTick).frameIndex, false);
    moveWindow(focusTick);
    renderWindow();
  });
  function chooseTick() {
    if (!active) return;
    cancelHistoryTick();
    const unchanged = selectedCurrent() && input.value === String(selection.tick);
    if (unchanged && !windowBusy() && setCollapsed(selection.frameIndex, false)) {
      focusTick = selection.tick;
      moveWindow(focusTick);
      renderWindow();
    }
    if (!mayNavigate(unchanged) || api.busy()) {
      if (unchanged) return;
      input.value = selection ? String(selection.tick) : '';
      say('Finish or discard the current frame or collision draft before selecting another tick.');
      return;
    }
    const { action } = api.state(), tick = Number(input.value);
    const index = readIndex();
    const location = input.value !== '' && index && ticks.locateIndexedTick(index, tick);
    if (!location || action.readOnly) {
      if (livePreview) {
        input.value = '';
        say('Select a finite authored tick to pause playback there.');
        return;
      }
      selection = null;
      rangeAcceptance = '';
      announce();
      say('Select a finite authored tick on the first pass. Zero-length and held elements have no editable tick.');
      syncControls();
      return;
    }
    if (!binding()) { say('Wait for the exact AIR Viewer binding, then select the tick again.'); return; }
    activateTick(action, tick, location, unchanged);
  }
  function activateTick(action, tick, location, unchanged = false, snapPreview = false) {
    cancelHistoryTick();
    if (!api.seekSelectedTick(location, !unchanged, snapPreview) || unchanged) return;
    livePreview = null;
    setCollapsed(location.frameIndex, false);
    focusTick = tick;
    selection = { id: ++sequence, action: action.number, frameIndex: location.frameIndex, tick, offset: location.offset };
    selectionBinding = bindingKey();
    input.value = String(tick);
    moveWindow(tick);
    announce();
    say(tickLabel(tick, location) + '.');
    syncControls();
  }
  function previewCurrent() {
    const { action } = api.state();
    return Boolean(livePreview && livePreview.action === action?.number && livePreview.binding === bindingKey());
  }
  function stopPlayback(message = 'Playback stopped. Select a finite tick to edit.') {
    if (!livePreview) return false;
    livePreview = null;
    api.pause();
    say(message);
    syncControls();
    return true;
  }
  function finishPlayback(paused, completed = false) {
    if (!livePreview) return false;
    const exact = previewCurrent(), intervals = livePreview.intervals;
    if (exact) api.freezePlaybackPose();
    const { action, frameIndex } = api.state(), index = readIndex();
    const canClaim = exact && !api.busy() && !api.propertyFieldsReadonly();
    if (intervals?.length && canClaim && index) {
      livePreview = null;
      claimRanges(intervals, action, frameIndex, index, { confirmFrame: true });
      return true;
    }
    const state = completed ? 'Preview finished. ' : paused ? 'Playback paused. ' : 'Playback stopped. ';
    stopPlayback(state + (intervals?.length ? 'Reselect ticks in the current AIR Viewer.' :
      intervals ? 'Select ticks or add an inclusive range.' : 'Select a finite tick to edit.'));
    if (!intervals && paused && canClaim) {
      const tick = index && ticks.displayedActionTick(index, frameIndex, api.playheadElapsed());
      const location = index && ticks.locateIndexedTick(index, tick);
      if (location) activateTick(action, tick, location, false, true);
      else say('Playback paused outside finite edit ticks. Select a finite tick to edit.');
    }
    return true;
  }
  function rangePlaybackBlock() {
    if (!multi.checked || !selection?.intervals || selectionReady()) return '';
    return rangeAcceptance === 'rejected' ? 'Reselect the ticks or add the range again before playing.' :
      'Wait for the selected ticks to be confirmed before playing.';
  }
  function togglePlayback() {
    if (finishPlayback(true)) return;
    const rangeBlock = rangePlaybackBlock();
    if (rangeBlock) { say(rangeBlock); return; }
    if (!mayNavigate(true) || api.busy() || clipboardPending) {
      say('Finish the current edit, save, or clipboard request before playing.');
      return;
    }
    const { action, model } = api.state(), exact = bindingKey();
    if (!action?.frames.length || api.propertyFieldsReadonly() || !model.sessionActiveOwnerDef || !model.sffPath || !exact) {
      say('Open an editable Action with an exact AIR Viewer binding before playing.');
      return;
    }
    cancelHistoryTick();
    const intervals = multi.checked ? Object.freeze(rangeIntervals().map(pair => Object.freeze([...pair]))) : null;
    livePreview = Object.freeze({ binding: exact, action: action.number, intervals });
    selection = null;
    focusedField = null;
    rangeAcceptance = '';
    input.value = '';
    announce();
    say(intervals?.length ? 'Preview playing. Edit ranges are retained. Changing them pauses playback.' :
      intervals ? 'Playing preview. Select ticks to pause and start a range.' : 'Playing preview. Pause or select a tick to edit.');
    api.play();
    syncControls();
  }
  mode.addEventListener('change', () => {
    if (!mayNavigate() || api.busy()) {
      mode.value = active ? 'tick' : 'traditional';
      say('Finish or discard the current frame or collision draft before changing timing mode.');
      return;
    }
    const { model } = api.state();
    if (mode.value === 'tick' && (!model.sessionActiveOwnerDef || !model.sffPath || !binding())) {
      mode.value = 'traditional';
      say('Open the exact character DEF and wait for its AIR and SFF binding before editing ticks.');
      return;
    }
    if (mode.value !== 'tick') stopPlayback();
    cancelHistoryTick();
    active = mode.value === 'tick';
    focusedField = null;
    controls.hidden = !active;
    tickWindow.hidden = !active;
    if (active) {
      document.body.dataset.airTimingMode = 'tick';
      api.pause();
      announce();
      say(multi.checked ? 'Select ticks or add an inclusive range. Ticks start at 0.' : 'Select one finite tick to edit its sprite, properties, or CLSN boxes.');
    } else {
      delete document.body.dataset.airTimingMode;
      selection = null;
      input.value = '';
      announce();
      syncPropertyFields(true);
      say('');
    }
    syncControls();
  });
  input.addEventListener('change', chooseTick);
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); chooseTick(); }
  });
  function setSprite(groupText, indexText) {
    const { action, frameIndex } = api.state(), frame = action.frames[frameIndex];
    const group = Number(groupText), index = Number(indexText);
    const valid = /^\d+$/.test(groupText) && /^\d+$/.test(indexText) && Number.isSafeInteger(group) && Number.isSafeInteger(index);
    draft = !selection.intervals && valid && group === frame.group && index === frame.index ? null : { kind: 'sprite', groupText, indexText, group, index, valid };
    syncSpriteFields(groupText, indexText);
    say(draft?.valid ? (selection.intervals ? 'Sprite draft for the selected ticks' : 'Sprite draft for tick ' + selection.tick) + '. Review before applying.' :
      draft ? 'Enter an attached sprite group and index as whole non-negative numbers.' : 'The tick keeps its original sprite.');
    syncControls();
  }
  for (const [index, field] of spriteFields.entries()) {
    field.addEventListener('input', event => {
      if (!active) return;
      event.stopImmediatePropagation();
      if (!selectionReady() || applying || stepPending !== null || nonSpriteDraft() || endpointActive() || api.busy()) {
        if (draft?.kind === 'sprite' && selectedCurrent()) syncSpriteFields(draft.groupText, draft.indexText);
        else restoreSpriteFields();
        say('Select a finite tick and finish or discard the current draft before choosing a sprite.');
        return;
      }
      const group = spriteFields[index - index % 2].value, number = spriteFields[index - index % 2 + 1].value;
      setSprite(group, number);
    }, true);
  }
  function validPropertyValue(key, text) {
    if (typeof text !== 'string') return false;
    if (key === 'flags') return /^(?:H|V|HV|VH)?$/i.test(text);
    if (key === 'blend') {
      const alpha = /^(?:AS|SS|SAS)(\d+)D(\d+)$/i.exec(text);
      return /^(?:A|A1|S)?$/i.test(text) || Boolean(alpha && alpha.slice(1).every(value => Number(value) <= 256));
    }
    if (propertyKind(key) === 'offset') return /^-?\d+$/.test(text) && Number.isSafeInteger(Number(text));
    return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text) && Number.isFinite(Math.fround(Number(text)));
  }
  function propertyValue(key, text) {
    if (key === 'flags') return text.toUpperCase() === 'VH' ? 'HV' : text.toUpperCase();
    if (key !== 'blend') return Number(text);
    const upper = text.toUpperCase(), alpha = /^(AS|SS|SAS)(\d+)D(\d+)$/.exec(upper);
    return alpha ? alpha[1] + Number(alpha[2]) + 'D' + Number(alpha[3]) : upper;
  }
  function readPropertyValue(key, field, initializeBlend = false) {
    if (key !== 'blend' || field === rightBlend) return field.value.trim();
    if (transparency.value === 'raw') return authoredBlend.value;
    const prefix = api.customBlendPrefix(transparency.value);
    if (!prefix) return { none: '', a: 'A', a1: 'A1', s: 'S' }[transparency.value] ?? null;
    const values = blendInputs.map(input => initializeBlend && input.value === '' ? '256' : input.value);
    return !blendInputs.some(input => input.validity.badInput) && values.every(value => /^\d+$/.test(value) && Number(value) <= 256) ?
      prefix + values[0] + 'D' + values[1] : null;
  }
  function stageBlendMode(reviewMode, field) {
    if (!selectionReady() || applying || stepPending !== null || staleIsolatedPropertyDraft() || draft && !blendModeDraft() ||
        api.busy() || clipboardPending || livePreview || api.playbackRunning() || api.hasCollisionDraft() || field === rightBlend) {
      syncPropertyFields();
      say('Finish or discard the current draft, then use Transparency to review the exact Blend mode.');
      return;
    }
    if (!reviewMode.available) {
      syncPropertyFields();
      say(reviewMode.reason);
      return;
    }
    const option = transparency.value, customMode = customBlendModes[api.customBlendPrefix(option)];
    const requested = customMode ? { mode: customMode } : { ...blendPresets[option] };
    if (!requested.mode) { syncPropertyFields(); return; }
    const baseline = reviewMode.sampled;
    if (requested.mode === baseline.mode) {
      draft = null;
      say('This tick already uses ' + blendModeNames[baseline.mode] + '. ' + (baseline.mode === 'none' ?
        'Normal takes no alpha.' : sampledBaseline('blend') ? 'Use Edit sampled Blend to change alpha.' :
          'Choose another mode or use the authored endpoint scope to edit the whole element.'));
      syncControls();
      return;
    }
    // On entry, the displayed authored operands do not count as typed overrides.
    if (field === transparency) for (const input of blendInputs) input.value = '';
    const lanes = blendInputs.map(input => input.value);
    let reason = '';
    if (customMode) {
      if (blendInputs.some(input => input.validity.badInput) || lanes.some(raw => raw !== '' && (!/^\d+$/.test(raw) || Number(raw) > 255))) {
        reason = 'Enter whole alpha values from 0 to 255.';
      } else if (baseline.mode === 'none' && lanes.includes('')) {
        reason = 'Enter both source and destination alpha when changing from Normal.';
      } else {
        for (const [index, lane] of ['src', 'dst'].entries()) if (lanes[index] !== '') requested[lane] = Number(lanes[index]);
      }
    }
    draft = { kind: 'blend-mode', option, lanes, requested, baseline, valid: !reason, selection, context: binding()?.context };
    const sample = blendModeNames[baseline.mode] + ' ' + baseline.src + '/' + baseline.dst;
    say('Maker Preview: ' + sample + ' → ' + blendModeNames[requested.mode] + '. ' +
      (reason || (customMode && baseline.mode !== 'none' ? 'Blank lanes keep their sampled alpha if exact. ' : '') + 'Review before applying.'));
    syncControls();
  }
  function stageProperty(key, typed) {
    const endpoint = endpointActive();
    const { action, frameIndex } = api.state();
    const flipReview = key === 'flags' && currentFlipReview();
    const kind = flipReview ? 'flip' : endpoint ? 'endpoint' : propertyKind(key);
    if (!selectionReady() || applying || stepPending !== null || staleEndpointDraft() || staleIsolatedPropertyDraft() || draft && draft.kind !== kind || api.busy() ||
        endpoint && key === 'flags' || (endpoint || flipReview) && (clipboardPending || livePreview || api.playbackRunning() || api.hasCollisionDraft())) {
      syncPropertyFields();
      say('Select a finite tick and finish or discard the current draft before changing frame properties.');
      return;
    }
    if (flipReview && !flipReview.available) {
      syncPropertyFields();
      say(flipReview.reason);
      return;
    }
    const frame = action.frames[frameIndex];
    const fields = { ...draft?.fields, [key]: typed };
    const original = key === 'flags' || key === 'blend' && validPropertyValue(key, frame.blend) ? propertyValue(key, frame[key] || '') : frame[key];
    if (!selection.intervals && validPropertyValue(key, typed) && propertyValue(key, typed) === original) delete fields[key];
    const entries = Object.entries(fields);
    const valid = entries.every(([name, value]) => validPropertyValue(name, value));
    const requested = valid ? Object.fromEntries(entries.map(([name, value]) => [name, propertyValue(name, value)])) : {};
    draft = entries.length ? { kind, fields, requested, valid,
      ...(flipReview ? { selection, context: binding()?.context } : {}) } : null;
    say(draft?.valid ? (endpoint ? 'Whole authored endpoint draft. Review the entered values and affected spans.' :
      flipReview ? 'Flip draft. Review the authored orientation and affected interpolation before applying.' :
        'Authored ' + kind + ' draft. Review the entered values before applying.') :
      draft ? (kind === 'offset' ? 'Enter a whole-number X or Y offset.' :
        'Enter a supported flip or blend token and finite scale or angle values. Custom alpha uses 0–256.') : 'The tick keeps its original values.');
    syncControls();
  }
  for (const { key, label, fields } of propertyFields) for (const field of fields) {
    field.addEventListener('focus', () => {
      focusedField = { key, label, field };
      if (active) syncPropertyFields();
    });
    field.addEventListener(field === transparency ? 'change' : 'input', event => {
      if (!active) return;
      event.stopImmediatePropagation();
      const blendReview = key === 'blend' && currentBlendModeReview();
      if (blendReview) stageBlendMode(blendReview, field);
      else stageProperty(key, readPropertyValue(key, field, field === transparency));
    }, true);
  }
  useField.onclick = () => {
    if (!useField.disabled && focusedField) stageProperty(focusedField.key, readPropertyValue(focusedField.key, focusedField.field));
  };
  function step(direction) {
    if (!selectionReady() || !binding() || api.busy() || applying || stepPending !== null || nonSpriteDraft() || endpointActive()) return;
    const { action, frameIndex } = api.state(), frame = action.frames[frameIndex];
    stepPending = ++stepSequence;
    api.post({ type: 'stepAirTickSprite', ...binding(), selectionId: selection.id, stepId: stepPending, direction,
      group: draft?.valid ? draft.group : frame.group, index: draft?.valid ? draft.index : frame.index });
    syncControls();
  }
  previous.onclick = () => step(-1);
  next.onclick = () => step(1);
  function discardDraft() {
    const label = draftLabel();
    if (interpolationDraft()) interpolationSelection = null;
    if (endpointDraft()) endpointSelection = null;
    draft = null;
    restoreSpriteFields();
    sync();
    say(label[0].toUpperCase() + label.slice(1) + ' draft discarded.');
  }
  revert.onclick = discardDraft;
  function submit(change, witness = {}) {
    const exact = binding();
    if (!selectionReady() || !exact || applying || stepPending !== null) { say('Select the current finite tick again.'); return; }
    const ownershipOperation = ['return-to-default', 'make-local'].includes(change?.operation?.kind) ? change.operation.kind : null;
    reviewedOperation = ownershipOperation === 'return-to-default' ? 'Return to default' :
      ownershipOperation === 'make-local' ? 'Make local' : change?.kind === 'sprite-offset-split' ? 'interpolation sprite split' :
      change?.kind === 'collision-offset-split' ? 'interpolation collision split' :
      change?.kind === 'flip-interpolated-split' ? 'Flip' : change?.kind === 'blend-mode-interpolated-split' ? 'Blend mode' :
      change?.kind === 'offset-sampled-split' ? 'sampled Offset' : change?.kind === 'scale-sampled-split' ? 'sampled Scale' :
      change?.kind === 'angle-sampled-split' ? 'sampled Angle' : change?.kind === 'blend-sampled-split' ? 'sampled Blend' :
      change?.kind === 'interpolation' ? 'interpolation' : change?.kind === 'endpoint' ? 'endpoint' :
      change?.kind === 'delete-ticks' ? 'deletion' : change?.kind === 'balance-durations' ? 'balancing' :
      change?.kind === 'consolidate-elements' ? 'consolidation' :
      change?.kind === 'redistribute-durations' ? (change.allocationScope === 'selected-runs' ? 'run redistribution' : 'redistribution') :
      Object.hasOwn(witness, 'runClipboardId') ? 'runs' : Object.hasOwn(witness, 'clipboardId') ? 'properties' : null;
    const exactSpriteOrBox = reviewedOperation === 'interpolation sprite split' || reviewedOperation === 'interpolation collision split';
    reviewedSplitSelection = (exactSpriteOrBox || ownershipOperation) && exact.context ? {
      selection, context: exact.context, ...(ownershipOperation === 'return-to-default' && { groupKey: change.groupKey })
    } : null;
    applying = true;
    api.post({ type: 'reviewAirTickEdit', ...exact, selectionId: selection.id, ...(selection.intervals ? { intervals: selection.intervals } : {}),
      ...witness, ...(change ? { change } : {}) });
    say(['Flip', 'Blend mode'].includes(reviewedOperation) ? 'Checking the exact ' + reviewedOperation + ' edit…' :
      ['sampled Offset', 'sampled Scale', 'sampled Angle', 'sampled Blend'].includes(reviewedOperation) ? 'Checking the exact ' + reviewedOperation + ' and the source split…' :
      exactSpriteOrBox ?
      'Checking exact interpolation samples and the source split…' :
      reviewedOperation === 'interpolation' ? 'Reviewing the authored incoming interpolation…' :
      reviewedOperation === 'endpoint' ? 'Reviewing the exact authored row and affected preview spans…' : 'Reviewing the exact tick source edit…');
    syncControls();
  }
  review.onclick = () => {
    if (!draft?.valid || durationDraft() || sampledDraft() || staleEndpointDraft() || staleIsolatedPropertyDraft() || api.busy()) return;
    submit(interpolationDraft() ? { kind: 'interpolation', changes: draft.changes } : endpointDraft() ?
      { kind: 'endpoint', fields: Object.freeze({ ...draft.requested }) } :
      flipDraft() ? { kind: 'flip-interpolated-split', fields: Object.freeze({ ...draft.requested }) } :
      blendModeDraft() ? { kind: 'blend-mode-interpolated-split', fields: Object.freeze({ ...draft.requested }) } :
      draft.kind === 'offset' ? { kind: 'offset', axes: draft.requested } :
      draft.kind === 'property' ? { kind: 'property', fields: draft.requested } :
        { kind: interpolationSplitReviewAvailable() ? 'sprite-offset-split' : 'sprite', group: draft.group, index: draft.index });
  };
  function authoredInterpolationFrame() {
    const { action, frameIndex } = api.state();
    return selectedCurrent() && !selection.intervals ? action?.frames[frameIndex] : null;
  }
  function interpolationChanges(frame) {
    return Object.fromEntries(interpolationChoices.flatMap(input => {
      const kind = input.dataset.interpolationChannel;
      return input.checked === Boolean(frame.interpolate?.includes(kind)) ? [] : [[kind, input.checked]];
    }));
  }
  function syncInterpolationTools() {
    interpolationTools.hidden = !active || multi.checked;
    const frame = authoredInterpolationFrame();
    const current = frame ? selection : null;
    if (current !== interpolationSelection) {
      interpolationSelection = current;
      for (const input of interpolationChoices) input.checked = Boolean(frame?.interpolate?.includes(input.dataset.interpolationChannel));
    }
    if (interpolationTools.hidden) return;
    const blocked = !selectionReady() || !frame || applying || stepPending !== null || Boolean(draft) || endpointActive() ||
      Boolean(clipboardPending || livePreview) || api.playbackRunning() ||
      api.busy() || api.hasCollisionDraft() || api.propertyFieldsReadonly();
    for (const input of interpolationChoices) input.disabled = blocked;
    stageInterpolation.disabled = blocked || !Object.keys(interpolationChanges(frame)).length;
    interpolationStatus.textContent = interpolationDraft() ? 'Draft staged. Review the authored relationship or discard it.' :
      frame ? 'Element ' + (selection.frameIndex + 1) + ' · authored incoming channels for this whole element. Preview updates after Apply.' :
        'Select one finite tick to identify the element.';
  }
  for (const input of interpolationChoices) input.onchange = syncInterpolationTools;
  stageInterpolation.onclick = () => {
    syncInterpolationTools();
    if (interpolationTools.hidden || stageInterpolation.disabled) return;
    const changes = Object.freeze(interpolationChanges(authoredInterpolationFrame()));
    draft = { kind: 'interpolation', changes, valid: true };
    say('Incoming interpolation draft staged. Source and preview are unchanged until Apply.');
    syncControls();
  };
  reviewDeletion.onclick = () => {
    syncClipboard();
    if (!reviewDeletion.disabled) submit({ kind: 'delete-ticks' });
  };
  reviewBalance.onclick = () => {
    syncClipboard();
    if (!reviewBalance.disabled) submit({ kind: 'balance-durations' });
  };
  reviewConsolidation.onclick = () => {
    syncClipboard();
    if (!reviewConsolidation.disabled) submit({ kind: 'consolidate-elements' });
  };
  function currentDurationScope() {
    if (!selectionReady() || !selection?.intervals) return {};
    const mode = durationScope.value;
    if (durationScopeCache?.selection === selection && durationScopeCache.mode === mode) return durationScopeCache;
    durationScopeCache = { selection, mode };
    const select = mode === 'selected-runs' ? ticks.selectTickRuns : ticks.selectWholeElements;
    try { durationScopeCache.scope = select(selection.intervals, readIndex(), api.state().action.frames.length); }
    catch (error) { durationScopeCache.error = error.message; }
    return durationScopeCache;
  }
  function durationRunCaption({ frameIndex, start, endExclusive }, mode) {
    const element = `Element ${frameIndex + 1}`;
    return mode === 'selected-runs' ? `${element}, Action ticks ${start}–${endExclusive - 1} (0-based)` : element;
  }
  function checkDurationDraft() {
    const { scope, values, mode } = draft;
    const durations = [];
    let total = 0, changed = false;
    for (const [position, run] of scope.elements.entries()) {
      const text = values[position], value = Number(text);
      if (!/^\d+$/.test(text) || !Number.isSafeInteger(value) || value <= 0) {
        return { reason: `Enter a positive whole number of ticks for ${durationRunCaption(run, mode).toLowerCase()}.` };
      }
      if (value > ticks.MAX_AUTHORED_DURATION) {
        return { reason: `${durationRunCaption(run, mode)} cannot exceed ${ticks.MAX_AUTHORED_DURATION} ticks.` };
      }
      total += value;
      if (!Number.isSafeInteger(total)) return { reason: 'The assigned total exceeds the safe integer range.' };
      durations.push(value);
      if (value !== run.duration) changed = true;
    }
    const difference = scope.selectedTicks - total;
    if (difference) {
      const magnitude = Math.abs(difference), units = magnitude === 1 ? 'tick' : 'ticks';
      return { total, reason: `${magnitude} ${units} ${difference > 0 ? 'still to assign' : 'over the selected total'}.` };
    }
    return changed ? { total, durations } : { total, reason: 'The assigned durations already match.' };
  }
  function canDraftDurations() {
    return active && selectionReady() && Boolean(selection?.intervals) && (!draft || durationDraft()) &&
      !applying && stepPending === null && !clipboardPending && !api.busy() && !api.hasCollisionDraft();
  }
  function beginDurationDraft(scope) {
    if (!durationDraft()) draft = { kind: 'durations', scope, mode: durationScope.value, values: scope.elements.map(item => String(item.duration)) };
  }
  function syncDurationTools() {
    durationTools.hidden = !active || !multi.checked;
    if (durationTools.hidden || !durationFormOpen()) return;
    const current = currentDurationScope(), manual = durationDraft();
    const scope = manual ? draft.scope : current.scope, mode = manual ? draft.mode : durationScope.value;
    durationScope.disabled = Boolean(draft || applying || api.busy() || api.hasCollisionDraft());
    const editable = Boolean(scope && current.scope === scope && canDraftDurations());
    if (durationFieldScope !== scope) durationPage = 0;
    const first = durationPage * durationPageSize, last = Math.min(first + durationPageSize, scope?.elements.length || 0);
    if (durationFieldScope !== scope || durationFieldPage !== durationPage) {
      durationFieldScope = scope;
      durationFieldPage = durationPage;
      durationFields.replaceChildren();
      for (let position = first; position < last; position++) {
        const run = scope.elements[position], caption = durationRunCaption(run, mode);
        const label = document.createElement('label'), field = document.createElement('input');
        label.textContent = `${caption} · ${run.duration} ${run.duration === 1 ? 'tick' : 'ticks'}`;
        field.type = 'text';
        field.inputMode = 'numeric';
        field.setAttribute('aria-label', `${caption} assigned duration`);
        field.oninput = () => {
          if (field.disabled || !canDraftDurations() || currentDurationScope().scope !== scope) return;
          beginDurationDraft(scope);
          draft.values[position] = field.value;
          syncControls();
        };
        label.append(field);
        durationFields.append(label);
      }
    }
    const validation = manual ? checkDurationDraft() : { total: scope?.selectedTicks, reason: 'Enter new durations or use the balanced preset.' };
    const notice = manual && applying ? 'Reviewing the assigned durations…' :
      manual && current.scope !== scope ? 'The AIR source, owner, or selection changed. Discard this duration draft.' :
      !scope ? current.error || (mode === 'selected-runs' ? 'Select at least two tick runs to redistribute.' : 'Select all ticks in at least two elements.') :
      !editable ? 'Finish or discard the current edit before changing durations.' :
      `Selected total: ${scope.selectedTicks} ticks.` + (validation.total === undefined ? '' : ` Assigned: ${validation.total} ticks.`) +
        (validation.reason ? ' ' + validation.reason : ' Ready for review.');
    if (durationStatus.textContent !== notice) durationStatus.textContent = notice;
    for (const [offset, label] of Array.from(durationFields.children).entries()) {
      const position = first + offset, field = label.lastElementChild;
      const value = manual ? draft.values[position] : String(scope.elements[position].duration);
      if (field.value !== value) field.value = value;
      field.disabled = !editable;
    }
    durationPageLabel.textContent = scope ? `${first + 1}–${last} of ${scope.elements.length} ${mode === 'selected-runs' ? 'selected tick runs' : 'selected elements'}` : '';
    durationPrevious.disabled = !first || applying;
    durationNext.disabled = !scope || last >= scope.elements.length || applying;
    durationPreset.disabled = !editable;
    durationReview.disabled = !editable || !validation.durations;
    durationDiscard.disabled = !manual || applying;
  }
  document.addEventListener('toggle', event => {
    if (event.target === durationTools || event.target === enclosingDurationTools()) syncControls();
  }, true);
  durationScope.onchange = () => {
    if (durationDraft()) durationScope.value = draft.mode;
    syncControls();
  };
  for (const [button, step] of [[durationPrevious, -1], [durationNext, 1]]) {
    button.onclick = () => { if (!button.disabled) { durationPage += step; syncDurationTools(); } };
  }
  durationPreset.onclick = () => {
    const { scope } = currentDurationScope();
    if (!scope || !canDraftDurations() || durationPreset.disabled) return;
    beginDurationDraft(scope);
    draft.values = ticks.balancedDurations(scope).durations.map(String);
    syncControls();
  };
  durationReview.onclick = () => {
    syncDurationTools();
    if (!durationReview.disabled && durationDraft()) submit({ kind: 'redistribute-durations', durations: checkDurationDraft().durations,
      ...(draft.mode === 'selected-runs' ? { allocationScope: 'selected-runs' } : {}) });
  };
  durationDiscard.onclick = () => { if (!durationDiscard.disabled && durationDraft()) revert.onclick(); };
  const chosenFields = () => [...clipboardFields.querySelectorAll('input:checked')].map(input => input.value);
  function showClipboard() {
    clipboardFields.hidden = clipboardActions.hidden = !clipboard;
    clipboardFields.replaceChildren();
    clipboardSource.textContent = clipboard
      ? 'Copied from Action ' + clipboard.from.action + ', element ' + clipboard.from.element + ', tick ' + clipboard.from.tick + '. Choose fields to paste. The copy expires when the AIR source changes.'
      : 'Select one finite tick to copy its authored fields.';
    if (!clipboard) return;
    for (const { key, label } of propertyFields) {
      const entry = clipboard.fields[key];
      const row = document.createElement('label'), check = document.createElement('input');
      row.className = 'timeline-check';
      check.type = 'checkbox';
      check.value = key;
      check.setAttribute('aria-label', 'Paste ' + label);
      const value = entry.token === null || entry.token === ''
        ? (entry.value === '' ? 'None' : String(entry.value)) + ' (default)' : entry.token;
      row.append(check, document.createTextNode(' ' + label + ' · ' + value + (entry.supported ? '' : ' (unavailable for paste)')));
      clipboardFields.append(row);
    }
  }
  function showRunClipboard() {
    runActions.hidden = !runClipboard;
    runSource.textContent = runClipboard
      ? 'Copied ' + runClipboard.tickCount + (runClipboard.tickCount === 1 ? ' tick' : ' ticks') + ' from Action ' + runClipboard.sourceAction +
        ' in ' + runClipboard.runCount + (runClipboard.runCount === 1 ? ' run. ' : ' runs. ') + 'Select one destination tick. The copy expires when the AIR source changes.'
      : 'Select finite ticks to copy sprites, authored properties and contact boxes as timed runs.';
    if (!runClipboard) insertSide.value = '';
  }
  function syncClipboard() {
    if (!clipboardPanel) return;
    for (const id of ['copyAirFrames', 'pasteAirFrames']) get(id)?.setAttribute('data-air-traditional-timing', '');
    clipboardPanel.hidden = !active;
    runPanel.hidden = !active;
    reviewDeletion.hidden = !active;
    reviewBalance.hidden = !active || !multi.checked;
    reviewConsolidation.hidden = reviewBalance.hidden;
    if (clipboard && clipboardBinding !== bindingKey()) {
      clipboard = null;
      showClipboard();
      clipboardStatus.textContent = 'The AIR source or owner changed. Copy authored properties again.';
    }
    if (runClipboard && runBinding !== bindingKey()) {
      runClipboard = null;
      showRunClipboard();
      runStatus.textContent = 'The AIR source or owner changed. Copy tick runs again.';
    }
    const stillCurrent = item => selectedCurrent() && item?.selectionId === selection.id && item.binding === bindingKey();
    if (clipboardPending && !stillCurrent(clipboardPending)) clipboardPending = null;
    if (pastePrepared && (!clipboard || !stillCurrent(pastePrepared) || pastePrepared.clipboardId !== clipboard.id ||
        JSON.stringify(pastePrepared.fieldMask) !== JSON.stringify(chosenFields()))) {
      pastePrepared = null;
      if (clipboard) clipboardStatus.textContent = 'Check the copied fields for the new selection.';
    }
    if (insertionPrepared && (!runClipboard || !stillCurrent(insertionPrepared) ||
        insertionPrepared.runClipboardId !== runClipboard.id || insertionPrepared.side !== insertSide.value)) {
      insertionPrepared = null;
      if (runClipboard) runStatus.textContent = 'Check the insertion for the new selection.';
    }
    const ready = active && selectionReady() && !draft && !applying && stepPending === null && !endpointActive() && !api.busy();
    reviewDeletion.disabled = !ready || Boolean(clipboardPending) || api.hasCollisionDraft();
    reviewBalance.disabled = reviewDeletion.disabled || !selection?.intervals;
    reviewConsolidation.disabled = reviewBalance.disabled;
    copyProperties.disabled = !ready || Boolean(selection?.intervals) || Boolean(clipboardPending);
    for (const input of clipboardFields.querySelectorAll('input')) input.disabled = applying || !clipboard?.fields[input.value]?.supported;
    const mask = chosenFields();
    clipboardAll.disabled = applying || !Object.values(clipboard?.fields || {}).some(field => field.supported);
    preparePaste.disabled = !ready || !clipboard || !mask.length || Boolean(clipboardPending);
    reviewPaste.disabled = preparePaste.disabled || !pastePrepared;
    copyRuns.disabled = !ready || Boolean(clipboardPending);
    insertSide.disabled = applying;
    checkInsertion.disabled = !ready || Boolean(selection?.intervals) || !runClipboard || !insertSide.value || Boolean(clipboardPending);
    reviewInsertion.disabled = checkInsertion.disabled || !insertionPrepared;
    syncInterpolationTools();
  }
  if (clipboardPanel) {
    showClipboard();
    showRunClipboard();
    function requestClipboard(operation, witness, notice, message) {
      const id = ++clipboardSequence;
      clipboardPending = { operation, requestId: id, selectionId: selection.id, binding: bindingKey(), ...witness };
      api.post({ type: operation, ...binding(), requestId: id, selectionId: selection.id,
        ...(selection.intervals ? { intervals: selection.intervals } : {}), ...witness });
      notice.textContent = message;
      syncClipboard();
    }
    function changedMask() {
      if (clipboardPending?.operation === 'checkAirTickPropertyPaste') clipboardPending = null;
      pastePrepared = null;
      clipboardStatus.textContent = '';
      syncClipboard();
    }
    copyProperties.onclick = () => {
      syncClipboard();
      if (!copyProperties.disabled) {
        pastePrepared = null;
        requestClipboard('copyAirTickProperties', {}, clipboardStatus, 'Reading authored properties from AIR source…');
      }
    };
    clipboardFields.onchange = changedMask;
    clipboardAll.onclick = () => {
      for (const input of clipboardFields.querySelectorAll('input:not(:disabled)')) input.checked = true;
      changedMask();
    };
    preparePaste.onclick = () => {
      syncClipboard();
      if (!preparePaste.disabled) {
        pastePrepared = null;
        requestClipboard('checkAirTickPropertyPaste', { clipboardId: clipboard.id, fieldMask: chosenFields() }, clipboardStatus,
          'Checking the selected fields against the current AIR source…');
      }
    };
    reviewPaste.onclick = () => {
      syncClipboard();
      if (reviewPaste.disabled) return;
      submit(null, { clipboardId: pastePrepared.clipboardId, fieldMask: pastePrepared.fieldMask });
    };
    copyRuns.onclick = () => {
      syncClipboard();
      if (copyRuns.disabled) return;
      insertionPrepared = null;
      requestClipboard('copyAirTickRuns', {}, runStatus, 'Reading authored tick runs from AIR source…');
    };
    insertSide.onchange = () => {
      if (clipboardPending?.operation === 'checkAirTickRunInsertion') clipboardPending = null;
      insertionPrepared = null;
      runStatus.textContent = '';
      syncClipboard();
    };
    checkInsertion.onclick = () => {
      syncClipboard();
      if (checkInsertion.disabled) return;
      insertionPrepared = null;
      requestClipboard('checkAirTickRunInsertion', { runClipboardId: runClipboard.id, side: insertSide.value }, runStatus,
        'Checking the insertion against the current AIR source…');
    };
    reviewInsertion.onclick = () => {
      syncClipboard();
      if (reviewInsertion.disabled) return;
      submit(null, { runClipboardId: insertionPrepared.runClipboardId, side: insertionPrepared.side });
    };
  }
  function collisionReferenceBlocked() {
    return active && (Boolean(livePreview) || multi.checked && (!selectionReady() || !rangeReference));
  }
  function syncCollisionActions() {
    const blocked = !selectionReady() || collisionReferenceBlocked() || endpointActive() || applying || stepPending !== null ||
      Boolean(draft) || api.hasCollisionDraft() || api.collisionBusy();
    for (const group of [1, 2]) {
      const clear = get('quickClearClsn' + group);
      if (clear) {
        clear.hidden = !active;
        clear.disabled = blocked;
      }
      const add = get('quickAddClsn' + group);
      if (add && !add.disabled) {
        const box = group === 1 ? 'Clsn1 attack box' : 'Clsn2 collision box';
        add.title = 'Add one ' + box + (active ? ' to the selected ticks' : ' to this frame');
      }
    }
    api.syncCollisionReturn?.();
  }
  function singleCollisionSelectionReady() {
    return active && !multi.checked && !selection?.intervals && selectionReady();
  }
  function currentCollisionOwnershipSeed(seed, operation) {
    const proof = operation === 'make-local' ? seed?.tickMakeLocal : seed?.tickReturnToDefault;
    if (!singleCollisionSelectionReady() || !proof?.available ||
        proof.selectionId !== selection.id || seed.selection?.action !== selection.action ||
        seed.selection?.elementIndex !== selection.frameIndex || seed.binding?.sourceFingerprint !== binding()?.sourceFingerprint) return false;
    if (!['declaresOnOriginalElement', 'offset', 'afterOwnership'].some(field => Object.hasOwn(proof, field))) return true;
    const expected = operation === 'make-local' ? 'element' :
      selection.offset === 0 ? 'default-declared-for-this-element' : 'inherited-default';
    return proof.declaresOnOriginalElement === true && Number.isSafeInteger(proof.offset) &&
      proof.offset === selection.offset && proof.afterOwnership === expected;
  }
  function collisionOwnershipBlocked(seed, operation) {
    return !currentCollisionOwnershipSeed(seed, operation) || endpointActive() || livePreview || draft || applying ||
      stepPending !== null || api.collisionBusy();
  }
  function allowCollision(kind, intent) {
    if (!active) return true;
    if (endpointActive()) {
      say('Turn off the authored endpoint scope before editing collision boxes.');
      return false;
    }
    if (livePreview) {
      say('Pause or select a tick before editing collision boxes.');
      return false;
    }
    if (['return-to-default', 'make-local'].includes(intent) && (multi.checked || selection?.intervals)) {
      say(intent === 'make-local' ? 'Select one finite tick to make its inherited collision block local.' :
        'Select one finite tick to return its local collision block to Default.');
      return false;
    }
    if (['add', 'delete', 'clear', 'return-to-default', 'make-local'].includes(intent) && api.collisionBusy()) {
      say('Finish the current AIR edit or save before changing collision boxes.');
      return false;
    }
    if (selectionReady() && !collisionReferenceBlocked() && !draft && !applying && stepPending === null &&
        ['clsn1', 'clsn2'].includes(kind) && ['begin', 'select', 'indexed-edit', 'edit', 'add', 'delete', 'clear', 'return-to-default', 'make-local'].includes(intent)) return true;
    if (collisionReferenceBlocked()) {
      if (rangeAcceptance !== 'pending' && rangeAcceptance !== 'rejected') say('Inspect a selected tick to edit a collision box across the selected range.');
      return false;
    }
    say('Select a finite tick to edit CLSN boxes. Finish or discard the current draft first.');
    return false;
  }
  function reviewCollision(message, seed) {
    const { groupKey, operation, slot } = message;
    if (!allowCollision(groupKey, operation.kind)) return;
    const ownershipOperation = ['return-to-default', 'make-local'].includes(operation.kind);
    if (ownershipOperation && (!currentCollisionOwnershipSeed(seed, operation.kind) || slot !== 0)) {
      say('Reopen the exact collision group and its shared Default on the selected tick.');
      return;
    }
    const structural = operation.kind !== 'edit';
    const interpolationSplit = interpolationSplitReviewAvailable();
    let witness;
    if (selection.intervals || structural || interpolationSplit) {
      const referenceFrame = selection.intervals ? rangeFrame : selection.frameIndex;
      const profile = seed?.selection?.profile, fingerprint = seed?.binding?.capabilityFingerprint;
      if (seed?.binding?.sourceFingerprint !== api.state().model.sourceFingerprint || seed?.selection?.action !== selection.action ||
          seed?.selection?.elementIndex !== referenceFrame || seed?.selection?.groupKey !== groupKey ||
          !Array.isArray(seed.records) || !profile || !fingerprint ||
          (operation.kind === 'add' ? slot !== seed.records.length :
             operation.kind !== 'clear' && !ownershipOperation && !seed.records.some(record => record.slot === slot && record.filled))) {
        say('Reopen the exact collision group on the selected reference element.');
        return;
      }
      witness = { referenceFrame, collisionProfile: profile, collisionCapabilityFingerprint: fingerprint };
    }
    if (interpolationSplit) {
      const exactOperation = operation.kind === 'delete' || operation.kind === 'edit' ? { ...operation, slot } : operation;
      submit({ kind: 'collision-offset-split', groupKey, operation: exactOperation }, witness);
      return;
    }
    const change = structural
      ? { kind: 'collision', groupKey, operation: operation.kind === 'delete' ? { kind: 'delete', slot } : operation }
      : { kind: 'collision', groupKey, slot, rect: operation.rect };
    submit(change, witness);
  }
  window.addEventListener('message', ({ data }) => {
    if (!active) return;
    if (data?.type === 'airHistoryTickReady') return acceptHistoryTickReady(data);
    if (data?.type === 'airTickEditResult') cancelHistoryTick();
    if (data?.type === 'airTickPropertyClipboardResult' || data?.type === 'airTickRunClipboardResult') {
      const pending = clipboardPending;
      if (!pending || data.operation !== pending.operation || data.requestId !== pending.requestId ||
          data.selectionId !== pending.selectionId || selection?.id !== pending.selectionId || pending.binding !== bindingKey()) return;
      const runs = data.type === 'airTickRunClipboardResult';
      if (runs !== ['copyAirTickRuns', 'checkAirTickRunInsertion'].includes(pending.operation)) return;
      clipboardPending = null;
      if (runs) {
        if (data.status === 'copied') {
          runClipboard = data.clipboard;
          runBinding = pending.binding;
          insertSide.value = '';
          showRunClipboard();
          runStatus.textContent = '';
        } else if (data.status === 'ready') {
          insertionPrepared = pending;
          runStatus.textContent = 'Ready to review ' + data.insertedTicks + (data.insertedTicks === 1 ? ' inserted tick.' : ' inserted ticks.') +
            (data.linkedWarning ? ' ' + data.linkedWarning : '');
        } else runStatus.textContent = data.reason;
      } else if (data.status === 'copied') {
        clipboard = data.clipboard;
        clipboardBinding = pending.binding;
        showClipboard();
        clipboardStatus.textContent = 'No fields selected for paste.';
      } else if (data.status === 'ready') {
        pastePrepared = pending;
        clipboardStatus.textContent = 'Ready to review changes to ' + data.changedTicks + (data.changedTicks === 1 ? ' tick.' : ' ticks.') +
          (data.affectsInterpolation ? ' Interpolation can also affect other selected ticks.' : '') +
          (data.linkedWarning ? ' ' + data.linkedWarning : '');
      } else clipboardStatus.textContent = data.reason;
      syncClipboard();
    } else if (data?.type === 'airTickRangeClaim') {
      const exact = binding();
      if (rangeAcceptance !== 'pending' || !selection?.intervals || !selectedCurrent() || !exact ||
          data.selectionId !== selection.id || data.referenceFrame !== rangeFrame ||
          data.context !== exact.context || data.sourceFingerprint !== exact.sourceFingerprint ||
          ['token', 'renderer', 'lease'].some(key => data.renderer?.[key] !== exact.renderer[key])) return;
      if (data.status === 'accepted') {
        rangeAcceptance = 'accepted';
        showAcceptedRange();
      } else if (data.status === 'rejected') {
        rangeAcceptance = 'rejected';
        say(data.message + ' Reselect the ticks or add the range again.');
      } else return;
      syncControls();
    } else if (data?.type === 'airTickSprite' && data.selectionId === selection?.id && data.stepId === stepPending) {
      stepPending = null;
      if (selectedCurrent()) setSprite(String(data.group), String(data.index));
      else sync();
    } else if (data?.type === 'airTickEditResult' && data.selectionId === selection?.id) {
      applying = false;
      if (data.status === 'applied') {
        const retainsTick = isolatedPropertyDraft() ||
          (sampledDraft() && reviewedOperation === draft.kind && draft.selection === selection && Boolean(draft.context));
        const retainsSplitTick = reviewedSplitSelection?.selection === selection;
        const retainedContext = retainsSplitTick ? reviewedSplitSelection.context : draft?.context;
        const retainedTick = (retainsTick || retainsSplitTick) && retainedContext === binding()?.context && selection.action === api.state().action?.number ?
          selection.tick : undefined;
        if (reviewedOperation === 'properties') {
          clipboard = null;
          showClipboard();
          clipboardStatus.textContent = 'The AIR source changed. Copy authored properties again to paste.';
        } else if (reviewedOperation === 'runs') {
          runClipboard = null;
          showRunClipboard();
          runStatus.textContent = 'The AIR source changed. Copy tick runs again to insert.';
        }
        draft = null;
        selection = null;
        endpointSelection = null;
        rangeAcceptance = '';
        input.value = '';
        api.finishCollision();
        restoreSpriteFields();
        const { action, frameIndex } = api.state();
        const index = retainedTick !== undefined && frameIndex === data.frameIndex && readIndex();
        const location = index && ticks.locateIndexedTick(index, retainedTick);
        if (location?.frameIndex === frameIndex) activateTick(action, retainedTick, location);
        if (!selection) announce();
        const returnGroup = reviewedSplitSelection?.groupKey;
        const declaresDefault = returnGroup && location?.frameIndex === frameIndex &&
          action.frames[frameIndex][returnGroup + 'Ownership'] === 'default-declared-for-this-element';
        say(reviewedOperation === 'Return to default' ? (declaresDefault
          ? 'The selected tick’s element now declares the shared collision Default. VS Code Undo restores the edit.'
          : 'Selected tick returned to the shared collision Default. VS Code Undo restores the edit.') :
          reviewedOperation === 'Make local' ? 'Selected collision group made local at the same tick. VS Code Undo restores the edit.' :
          reviewedOperation === 'interpolation sprite split' ? 'Exact interpolation sprite split applied. VS Code Undo restores the edit.' :
          reviewedOperation === 'interpolation collision split' ? 'Exact interpolation collision split applied. VS Code Undo restores the edit.' :
          reviewedOperation === 'sampled Offset' ? 'Sampled Offset updated. VS Code Undo restores the edit.' :
          reviewedOperation === 'sampled Scale' ? 'Sampled Scale updated. VS Code Undo restores the edit.' :
          reviewedOperation === 'sampled Angle' ? 'Sampled Angle updated. VS Code Undo restores the edit.' :
          reviewedOperation === 'sampled Blend' ? 'Sampled Blend updated. VS Code Undo restores the edit.' :
          reviewedOperation === 'Flip' ? 'Flip updated. VS Code Undo restores the edit.' :
          reviewedOperation === 'Blend mode' ? 'Blend mode updated. VS Code Undo restores the edit.' :
          reviewedOperation === 'endpoint' ? 'Authored endpoint updated. VS Code Undo restores the edit.' :
          reviewedOperation === 'interpolation' ? 'Incoming interpolation updated. VS Code Undo restores the edit.' :
          reviewedOperation === 'deletion' ? 'Selected ticks deleted. VS Code Undo restores the edit.' :
          reviewedOperation === 'balancing' ? 'Selected element durations balanced. VS Code Undo restores the edit.' :
          reviewedOperation === 'consolidation' ? 'Selected elements consolidated. VS Code Undo restores the edit.' :
          reviewedOperation === 'redistribution' ? 'Selected element durations redistributed. VS Code Undo restores the edit.' :
          reviewedOperation === 'run redistribution' ? 'Selected tick run durations redistributed. VS Code Undo restores the edit.' :
          'Tick updated. VS Code Undo restores the edit. Select a tick again to continue.');
        appliedStatus = { binding: bindingKey(), action: api.state().action?.number };
      } else if (reviewedOperation === 'properties') clipboardStatus.textContent = 'Paste cancelled. The selected fields are still available to review.';
      else if (reviewedOperation === 'runs') runStatus.textContent = 'Insertion cancelled. The copied runs are still available to review.';
      else if (reviewedOperation === 'interpolation') say('Interpolation edit cancelled. Review the draft again or discard it.');
      else if (reviewedOperation === 'Blend mode') say('Blend mode edit cancelled. Review the draft again or discard it.');
      else if (reviewedOperation === 'deletion') say('Deletion cancelled. The selected ticks are still available to review.');
      else if (reviewedOperation === 'balancing') say('Duration balancing cancelled. The selected elements are still available to review.');
      else if (reviewedOperation === 'consolidation') say('Consolidation cancelled. The selected elements are still available to review.');
      else if (reviewedOperation === 'redistribution') say('Duration redistribution cancelled. The assigned values are still available to review.');
      else if (reviewedOperation === 'run redistribution') say('Tick run redistribution cancelled. The assigned values are still available to review.');
      else say('Edit cancelled. Review the draft again or discard it.');
      reviewedOperation = null;
      reviewedSplitSelection = null;
      syncControls();
    } else if (data?.type === 'error' && ['airTickSelection', 'stepAirTickSprite', 'reviewAirTickEdit'].includes(data.operation)) {
      if (livePreview || (data.selectionId !== undefined && data.selectionId !== selection?.id) ||
          (data.operation === 'airTickSelection' && Boolean(selection) && data.selectionId === undefined) ||
          (data.operation === 'stepAirTickSprite' && (stepPending === null || data.stepId !== stepPending)) ||
          (data.operation === 'reviewAirTickEdit' && (!applying || data.selectionId !== selection?.id))) return;
      applying = false;
      stepPending = null;
      if (reviewedOperation === 'properties') {
        pastePrepared = null;
        clipboardStatus.textContent = data.message;
      } else if (reviewedOperation === 'runs') {
        insertionPrepared = null;
        runStatus.textContent = data.message;
      }
      reviewedOperation = null;
      reviewedSplitSelection = null;
      say(data.message);
      syncControls();
    }
  });
  return { active: () => active, sync, syncPropertyFields, frameSelected, previewBinding, rendererConfirmed, mayNavigate,
    applyHistoryModel, cancelHistoryTick,
    togglePlayback, stopPlayback, stopPlaybackByUser: () => finishPlayback(false),
    renderPlaybackPosition, playingPreview: () => Boolean(livePreview), previewRequest, previewRequestCurrent,
    previewFinished: () => finishPlayback(false, true),
    allowCollision, collisionReferenceBlocked, reviewCollision, syncCollisionActions, singleCollisionSelectionReady,
    currentCollisionOwnershipSeed, collisionOwnershipBlocked,
    interpolationSplitReviewAvailable };
}

function clientScript() {
  return '(' + runtime.toString() + ')(tickEditApi, ' + tickSelection.clientScript() + ', ' + tickInspect.clientScript('airVisual') + ')';
}

module.exports = { install, clientScript };
