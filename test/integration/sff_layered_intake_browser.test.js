'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const test = require('node:test');
const controls = require('../../src/sff_layered_intake_controls');
const { rgbaPng } = require('../../src/sff_reader');

const edge = process.env.IKEMAKER_TEST_CHROMIUM || path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft','Edge','Application','msedge.exe');
test('layer settings keep independent drafts and review one staged batch with composite controls', { skip: !fs.existsSync(edge) }, () => {
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'ikemaker-layer-settings-browser-')), filename=path.join(directory,'test.html');
  const uri = 'data:image/png;base64,' + rgbaPng(1,1,Buffer.from([0,0,255,255])).toString('base64');
  fs.writeFileSync(filename, `<!doctype html><meta charset="utf-8"><style>${controls.styles()}</style>${controls.html('t')}<output id="result">Pending</output><script>
${controls.clientScript()}
const get=name=>document.getElementById('tLayered'+name), assertions=[];
const check=(condition,label)=>{assertions.push(label);if(!condition)throw Error(label)};
const change=node=>node.dispatchEvent(new Event('change'));
const base={numbering:{group:5,startIndex:3,step:1,collisionPolicy:'stop'},palette:{mode:'own',order:'first-occurrence'}};
const entries=['base','layer1','layer2'].map((key,slot)=>({slot,palette:'own',group:{key,name:key,sources:[{id:key+'a',name:key+'a'},{id:key+'b',name:key+'b'}]}}));
const art=entries.map(entry=>({key:entry.group.key,name:entry.group.name,palette:'own'}));
const rows=entries.flatMap(entry=>entry.group.sources.map((row,index)=>({id:row.id,label:row.name,layerKey:entry.group.key,identity:(5+entry.slot*10000)+','+index,preview:true,mode:'generated'})));
const review={token:'reviewed',artwork:art,items:rows,skipped:[],warnings:[],composites:[{id:'psd:0',label:'Pose 1'}],playback:{'layer:base':rows.slice(0,2).map(row=>({id:row.id,durationMs:1000}))}};
let ui, requests=[];
const options={eligible:true,entries,base,palettes:[],airTargets:[],writerMode:'ikemaker',changed(){ui=installAdvancedLayeredControls('t',options)},send(message){
  requests.push(message);
  if(message.action==='layeredIntakeReview')ui.receive({type:message.action,revision:message.revision,state:review});
  if(message.action==='layeredIntakeFrame')ui.receive({type:message.action,revision:message.revision,frameRequest:message.frameRequest,frame:{id:message.sourceId,layerKeys:message.sourceId==='psd:0'?art.map(row=>row.key):[rows.find(row=>row.id===message.sourceId).layerKey],width:1,height:1,original:${JSON.stringify(uri)},indexed:${JSON.stringify(uri)}}});
}};
try {
  ui=installAdvancedLayeredControls('t',options);
  get('Enable').click(); get('Configure').click();
  check(get('Layer').value==='base','opens first artwork');
  const field=()=>[...get('Fields').querySelectorAll('fieldset')].find(field=>field.querySelector('legend')?.textContent==='Sprite group');
  function group(value){const selects=field().querySelectorAll('select');selects[0].value='override';change(selects[0]);const input=field().querySelector('input');input.value=value;change(input);}
  group('7'); get('Next').click(); check(get('Layer').value==='layer1','next artwork');
  group('999'); get('Cancel').click();
  get('Configure').click(); check(field().querySelector('input').value==='7','previous page retained');
  get('Next').click(); check(field().querySelector('select').value==='inherit','current page reverted');
  get('Keep').click();
  get('Review').click(); check(requests[0].advancedLayered.overrides.length===1,'only sparse override reviewed');
  check(get('Indexed').src.startsWith('data:image/png;')&&!ui.ready(),'staged preview alone needs each layer');
  get('Play').click(); check(get('Play').textContent==='Pause sequence','play uses explicit control'); get('Play').click();
  get('Scope').value='composite';change(get('Scope'));check(!get('StackField').hidden&&/stack order/.test(get('FrameCount').textContent),'composition requires reviewed stack order');
  get('Stack').value='top-first';change(get('Stack'));check(ui.ready()&&requests.at(-1).stackDirection==='top-first','composite returns actual staged evidence for all visible layers');
  get('Enable').click();check(/retain overrides/.test(get('Status').textContent),'compact mode keeps overrides inactive');
  document.getElementById('result').textContent='Layer wizard passed';
}catch(error){document.getElementById('result').textContent=error.message;}
</script>`);
  try {
    const result=spawnSync(edge,['--headless','--disable-gpu','--no-first-run',
      `--user-data-dir=${path.join(directory,'profile')}`,'--dump-dom',pathToFileURL(filename).href],
      {encoding:'utf8',timeout:30000,maxBuffer:2*1024*1024});
    assert.ifError(result.error);
    assert.equal(/<output id="result">([^<]+)<\/output>/.exec(result.stdout)?.[1],'Layer wizard passed');
  } finally { fs.rmSync(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100}); }
});
