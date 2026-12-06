'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const test = require('node:test');
const controls = require('../../src/sff_conversion_preview_controls');
const { stageConversionReview } = require('../../src/sff_conversion_review');
const { planPreviewSequence } = require('../../src/sff_intake_preview_sequence');
const { indexedSourcePng, rgbaPng } = require('../../src/sff_reader');

const edge = process.env.IKEMAKER_TEST_CHROMIUM || path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe');

test('generic conversion preview shows exact cropped pixels, keeps view coordinates aligned and gates approval', { skip: !fs.existsSync(edge) }, () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ikemaker-conversion-preview-'));
  try {
    const width = 240, height = 80, x = 15, y = 10;
    const indices = Buffer.alloc(width * height), rgba = Buffer.alloc(indices.length * 4);
    const at = y * width + x;
    indices[at] = 1;
    rgba.set([255, 0, 0, 255], at * 4);
    const colors = Array.from({ length: 256 }, (_, i) => i === 1 ? [10, 20, 30, 255] : [0, 0, 0, 0]);
    const pixels = { original: rgbaPng(width, height, rgba), prepared: indexedSourcePng(width, height, indices, colors) };
    const sources = Array.from({ length: 27 }, (_, i) => ({ id: 'frame-' + i, label: 'Frame ' + (i + 1), ...pixels }));
    const stage = stageConversionReview({ sources, finalRows: sources.map((_, ordinal) => ({ ordinal, cropMode: 'before-axis', identity: '1,' + ordinal })),
      binding: { targetRevision: 'sff-hash', writer: 'ikemaker' } });
    const provenance = sources.map((_, i) => ({ role: 'gif-frame', sourceFile: 'frame.gif', sourceByteHash: 'GIF', timingAvailable: true, delayMs: i === 0 ? 60 : 100 }));
    const frames = [stage.frame(0), stage.frame(26)];
    const pages = [stage.page(0), stage.page(1), stage.page(2)];
    const plan = planPreviewSequence(stage.state.items, provenance, { selectedIds: [sources[0].id, sources[26].id], timing: 'gif', loop: true });
    const filename = path.join(directory, 'preview.html');
    fs.writeFileSync(filename, `<!doctype html><meta charset="utf-8"><style>${controls.styles()}</style>${controls.html('t')}<output id="result">Pending</output><script>
${controls.clientScript()}
const get=id=>document.getElementById('tConversion'+id);
const check=(ok,label)=>{if(!ok)throw Error(label)};
const state=${JSON.stringify({ ...stage.state, animation: { gif: true } })},frames=${JSON.stringify(frames)},pages=${JSON.stringify(pages)},plan=${JSON.stringify(plan)};
let ui, requests=[], tick, noConversion=false;
window.requestAnimationFrame=fn=>{tick=fn;return 1};window.cancelAnimationFrame=()=>{tick=null};
const reply=request=>{
  const message={...request,type:request.action};
  if(request.action==='conversionReview')message.state=noConversion?{notRequired:true,items:[],pageCount:0}:state;
  if(request.action==='conversionFrame')message.frame=request.index===0?frames[0]:request.index===26?frames[1]:null;
  if(request.action==='conversionPage')message.rows=pages[request.page];
  if(request.action==='conversionAnimation')message.plan=plan;
  return message;
};
const change=(control,value,type='change')=>{control.value=value;control.dispatchEvent(new Event(type))};
try {
  ui=installConversionPreview('t',{send(request){requests.push(request);ui.receive(reply(request));}});
  ui.update({active:true,bindingKey:'settings-a',reviewDestinations:true});
  check(ui.ready('buildNow')&&ui.intent().previewConversion===false,'optional preview');
  get('Enabled').click();
  check(!ui.ready('buildNow')&&!get('Review').hidden,'checked preview awaits review');
  get('Review').click();
  check(ui.ready('buildNow')&&!ui.ready('stage')&&ui.intent().conversionApproval.token===state.token,'write-bound receipt');
  check(get('Original').getAttribute('src')===frames[0].original&&get('Indexed').getAttribute('src')===frames[0].indexed,'exact original and indexed PNGs');
  check(/1×1 at 15, 10/.test(get('Name').textContent),'crop label with origin');
  change(get('Mode'),'original','input');check(get('IndexedPane').hidden,'Original mode');
  change(get('Mode'),'indexed','input');check(get('OriginalPane').hidden,'Indexed mode');
  change(get('Mode'),'side-by-side','input');
  change(get('Zoom'),'400','input');
  check(get('Original').style.width==='960px'&&get('Indexed').style.width==='4px'&&get('Indexed').style.left==='60px'&&get('Indexed').style.top==='40px','aligned crop and shared zoom');
  get('OriginalPane').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',cancelable:true}));
  check(get('OriginalPane').scrollLeft===32&&get('IndexedPane').scrollLeft===32,'keyboard pan is synchronized');
  get('Palette').open=true;get('Palette').ontoggle();
  check(get('Swatches').children[1].getAttribute('aria-label')==='Index 1: RGBA 10, 20, 30, 255','current image palette');
  get('Mark').click();get('Gallery').open=true;get('Gallery').ontoggle();
  get('NextPage').click();get('NextPage').click();
  check(get('Items').children.length===3&&get('Page').textContent==='Page 3 of 3','all admitted conversion images paged');
  get('Items').lastElementChild.querySelector('input').click();
  get('MarkedOnly').click();
  check(/1 of 2/.test(get('Name').textContent),'review-only subset');
  check(!tick&&get('Play').textContent==='Play preview','animation defaults paused');
  change(get('Timing'),'gif');get('Play').click();
  check(requests.at(-1).timing==='gif'&&requests.at(-1).selectedIds.join()===state.items[0].id+','+state.items[26].id,'animation sends exact preview subset');
  tick(0);tick(60);
  check(get('Indexed').getAttribute('src')===frames[1].indexed&&/2 of 2/.test(get('Name').textContent),'GIF duration advances to same-frame input/output');
  get('Play').click();check(!tick,'pause stops playback');
  const obsolete=requests.find(request=>request.action==='conversionReview');
  change(get('Destination'),'stage');
  ui.receive(reply(obsolete));
  check(get('Comparison').hidden&&!ui.ready('stage'),'destination invalidates and rejects stale state');
  get('Review').click();
  check(ui.ready('stage')&&!ui.ready('buildNow')&&ui.intent().conversionDestination==='stage','stage-bound receipt');
  ui.update({active:true,bindingKey:'settings-b',reviewDestinations:true});
  check(get('Comparison').hidden&&!ui.ready('stage'),'settings invalidate approval');
  noConversion=true;
  get('Review').click();
  check(/No images require indexed-conversion preview/.test(get('Status').textContent)&&get('Comparison').hidden,'no-conversion review status');
  check(ui.ready('stage')&&!ui.ready('buildNow')&&ui.intent().previewConversion===true&&ui.intent().conversionApproval===null,'no-conversion result authorizes only its reviewed destination without a token');
  change(get('Destination'),'write');
  check(!ui.ready('stage')&&!ui.ready('buildNow'),'destination change clears no-conversion result');
  get('Review').click();
  check(ui.ready('buildNow')&&!ui.ready('stage')&&ui.intent().conversionApproval===null,'write can proceed after its own no-conversion review');
  get('Enabled').click();
  check(ui.ready('stage')&&ui.intent().conversionApproval===null,'turning preview off allows normal route');
  noConversion=false;
  ui.update({active:true,bindingKey:'compact named layers',fixedDestination:'write'});
  get('Enabled').click();get('Review').click();
  check(get('DestinationField').hidden&&ui.intent().conversionDestination==='write','compact named layers have a fixed Write SFF destination');
  check(ui.ready('buildNow')&&!ui.ready('stage')&&ui.intent().conversionApproval.token===state.token,'fixed destination has a viewed receipt');
  ui.dispose();
  document.getElementById('result').textContent='Conversion preview browser passed';
} catch(error) { document.getElementById('result').textContent=error.message; }
</script>`);
    const run = spawnSync(edge, ['--headless', '--disable-gpu', '--no-first-run', `--user-data-dir=${path.join(directory, 'profile')}`,
      '--dump-dom', pathToFileURL(filename).href], { encoding: 'utf8', timeout: 30_000, maxBuffer: 3 * 1024 * 1024 });
    assert.ifError(run.error);
    assert.equal(/<output id="result">([^<]+)<\/output>/.exec(run.stdout)?.[1], 'Conversion preview browser passed');
  } finally { fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
});
