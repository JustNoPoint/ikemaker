'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const controls = require('../../src/sff_quick_index_controls');
const registration = require('../../src/sff_intake_preview');
const { createQuickIndexReview, stageQuickIndex } = require('../../src/sff_quick_index_intake');
const { rgbaPng } = require('../../src/sff_reader');

const edge = process.env.IKEMAKER_TEST_CHROMIUM || path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe');

test('browser reviews real staged pixels, switches modes, pages all images, marks a subset, and invalidates edited settings', { skip: !fs.existsSync(edge) }, () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ikemaker-quick-index-browser-'));
  const sourceRows = Array.from({ length: 27 }, (_, index) => ({ id: String(index), name: `Frame ${index + 1}`, indexed: false }));
  const pixels = rgbaPng(2, 1, Buffer.from([255, 0, 0, 255, 0, 0, 255, 255]));
  const admission = { paths: sourceRows.map(row => `${row.name}.png`), admittedBuffers: sourceRows.map(() => pixels), sourceProvenance: sourceRows.map((_,index) => ({ role:'gif-frame', sourceFile:'pose.gif', sourceByteHash:'reviewed-source', sourceOrdinal:index, timingAvailable:true, delayMs:40+index })) };
  const reviewer = createQuickIndexReview(request => ({ admission, options: { sourceIds: sourceRows.map(row => row.id), settings: request.quickIndexSettings } }));
  const review = reviewer.handle({ action: 'quickIndexReview', revision: 1 });
  const token = review.state.token;
  const frames = sourceRows.map((_, index) => reviewer.handle({ action: 'quickIndexFrame', revision: 1, token, frameRequest: index, index }).frame);
  const colorOptions = { sourceIds: sourceRows.map(row => row.id), settings: { transparency: { mode: 'alpha' } }, destination: { intent: 'write' }, occupiedPalettes: new Set() };
  const original = stageQuickIndex(admission, colorOptions);
  const recolored = stageQuickIndex(admission, { ...colorOptions, workshopReview: { ...original.workshopReview, edits: [{ slot:1,rgb:[0,255,0] }] } });
  const filename = path.join(directory, 'preview.html');
  fs.writeFileSync(filename, `<!doctype html><meta charset="utf-8"><style>${controls.styles()}</style>${controls.html('t')}<section><input id="offsetY"></section><output id="result">Pending</output><script>
${controls.clientScript()}
const installRegistration=(${registration.clientScript()});
const get=id=>document.getElementById('tQuickIndex'+id);
let state=${JSON.stringify(review.state)}, frames=${JSON.stringify(frames)};
let ui, requests=[], timer, reduced, delayReply=false, masterChanges=0;
window.setTimeout=(callback)=>{timer=callback;return 1};
window.clearTimeout=()=>{timer=undefined};
window.matchMedia=()=>({matches:true,addEventListener(_type, listener){reduced=listener;}});
const respondSequence=request=>{const frames=state.items.map((row,position)=>({id:row.id,position,durationMs:40+position})).filter(row=>request.selectedIds.includes(row.id));ui.receive({type:request.action,revision:request.revision,playbackRequest:request.playbackRequest,token:request.token,sequence:{frames,loop:request.loop}});};
const check=(ok,label)=>{if(!ok)throw Error(label)};
try {
ui=installQuickIndexControls('t',{changed(){},masterChanged(){masterChanges++;},send(request){requests.push(request);if(request.action==='quickIndexReview')ui.receive({type:request.action,revision:request.revision,state});else if(request.action==='quickIndexFrame')ui.receive({type:request.action,revision:request.revision,frameRequest:request.frameRequest,token:request.token,frame:frames[request.index]});else if(request.action==='quickIndexSequence'){if(!delayReply)respondSequence(request);}else ui.receive({type:request.action,revision:request.revision,token:request.token,rows:request.indices.map(index=>({index,image:frames[index].indexed}))});}});
ui.update({active:true,sourceRows:${JSON.stringify(sourceRows)},destinationKey:'1,0',reviewDestinations:true});
check(!ui.ready(),'unreviewed state');
get('Preview').click();get('Review').click();
check(ui.ready(),'reviewed state');
check(ui.ready('buildNow')&&!ui.ready('stage')&&ui.intent().quickIndexDestination==='write','approval is available only to the reviewed destination');
check(get('Original').src.startsWith('data:image/png;')&&get('Indexed').src.startsWith('data:image/png;'),'exact data URIs');
get('Mode').value='side-by-side';get('Mode').dispatchEvent(new Event('input'));
check(!get('OriginalPane').hidden&&!get('IndexedPane').hidden,'side by side');
get('Zoom').value='400';get('Zoom').dispatchEvent(new Event('input'));
check(get('Original').style.width==='8px'&&get('Indexed').style.width==='8px','synchronized zoom');
get('Mark').click();get('Items').parentElement.open=true;get('Items').parentElement.ontoggle();
get('NextPage').click();get('NextPage').click();
check(get('Items').children.length===3&&/Page 3 of 3/.test(get('Page').textContent),'third page');
get('Items').lastElementChild.click();get('Mark').click();get('MarkedOnly').click();
check(/2 of 2/.test(get('Name').textContent),'marked subset');
get('Previous').click();check(/Frame 1/.test(get('Name').textContent),'keyboard-operable previous button');
check(!requests.some(request=>request.action==='quickIndexSequence'),'reduced motion does not autoplay');
get('Timing').value='gif';get('Timing').dispatchEvent(new Event('change'));
get('Play').click();
const requested=requests.findLast(request=>request.action==='quickIndexSequence');
check(requested.timing==='gif'&&requested.selectedIds.join(',')==='0,26'&&get('Play').textContent==='Pause sequence','explicit GIF playback consumes only marked frames');
timer();check(/Frame 27/.test(get('Name').textContent),'playback advances to the second marked source');
timer();check(get('Play').textContent==='Play sequence'&&get('PlaybackStatus').textContent==='Playback finished.','non-loop sequence stops at last frame');
get('Loop').click();get('Play').click();reduced({matches:true});
check(!timer&&get('PlaybackStatus').textContent==='Paused for reduced motion.','preference change pauses running sequence');
delayReply=true;get('Play').click();const stale=requests.findLast(request=>request.action==='quickIndexSequence');
get('Destination').value='stage';get('Destination').dispatchEvent(new Event('change'));
check(!ui.ready('stage')&&!ui.ready('buildNow')&&get('Comparison').hidden,'changed destination invalidates approval and comparison');
respondSequence(stale);check(get('Play').textContent==='Play sequence'&&get('Comparison').hidden,'stale playback reply is discarded');
get('Review').click();check(ui.ready('stage')&&!ui.ready('buildNow')&&ui.intent().quickIndexDestination==='stage','new approval is available only to Stage');
get('Preserve').click();check(!ui.ready()&&get('Comparison').hidden&&ui.settings().transparency.mode==='alpha','changed key invalidates preview');
state=${JSON.stringify(recolored.state)};frames=[${JSON.stringify(recolored.frame(0))}];
get('Items').parentElement.open=false;
get('Review').click();
check(!ui.ready()&&!get('ReviewRecolorField').hidden&&!get('ReviewRecolor').disabled,'RGB change review needs explicit approval');
check(get('Original').src===frames[0].beforeRecolor&&get('Indexed').src===frames[0].indexed,'comparison uses actual indexed before and after');
check(/27 pixels/.test(get('RecolorSummary').textContent)&&/1 pixel recolored/.test(get('Name').textContent),'total and per-frame counts');
get('ReviewRecolor').click();check(ui.ready()&&ui.intent().quickIndexApproval.recolorToken===state.recolor.token,'specific RGB approval');
get('Order').value='hue';get('Order').dispatchEvent(new Event('change'));
check(!ui.ready()&&get('ReviewRecolorField').hidden&&!ui.intent().quickIndexApproval,'edited settings invalidate RGB approval');
get('Preserve').click();
get('Key').value='explicit';get('Key').dispatchEvent(new Event('change'));
get('Color').value='#eb0164';get('Color').dispatchEvent(new Event('change'));
get('Scope').value='edge-connected';get('Scope').dispatchEvent(new Event('change'));
get('Tolerance').value='12';get('Tolerance').dispatchEvent(new Event('change'));
ui.update({active:false,master:true,sourceRows:${JSON.stringify(sourceRows)},destinationKey:'master:1,1'});
check(get('Root').hidden&&!get('Master').hidden&&get('MasterCarry').checked,'exact-master transition discloses retained key');
const mask=ui.masterIntent().masterTransparency;
check(mask.mode==='explicit'&&mask.color.join(',')==='235,1,100'&&mask.scope==='edge-connected'&&mask.tolerance===12,'exact-master inherits reviewed mask policy');
const previewed=[{id:'source',name:'Original',width:2,height:1,previewImage:frames[0].original,previewUsedColors:[[235,1,100,128]]}];
const palettes=[{id:'1,1',colors:[[0,0,0,0],[20,20,20,255]]}];
const registrationNote=()=>document.querySelector('#quickRegistrationPreview output').textContent;
installRegistration('quick',previewed,'top-left',0,0,'master:1,1',palettes,'none',true);
check(registrationNote().startsWith('Source registration before color keying.'),'registration defers masked matching to the actual review');
get('MasterCarry').click();
check(masterChanges===1&&!ui.masterIntent().masterTransparency,'user can return to existing-alpha mapping explicitly');
installRegistration('quick',previewed,'top-left',0,0,'master:1,1',palettes,'none',false);
check(registrationNote().startsWith('Cannot commit:'),'unmasked unmatched source retains its warning');
document.getElementById('result').textContent='Quick Index browser passed';
} catch(error){document.getElementById('result').textContent=error.message;}
</script>`);
  try {
    const result = spawnSync(edge, ['--headless', '--disable-gpu', '--no-first-run', `--user-data-dir=${path.join(directory, 'profile')}`,
      '--dump-dom', require('node:url').pathToFileURL(filename).href], { encoding: 'utf8', timeout: 30_000, maxBuffer: 3 * 1024 * 1024 });
    assert.ifError(result.error);
    const status = /<output id="result">([^<]+)<\/output>/.exec(result.stdout)?.[1];
    assert.equal(status, 'Quick Index browser passed');
  } finally { fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
});
