'use strict';

const CLEANUP = Object.freeze({
  clear: ['Clear palette…','Review clearing editable RGB to black in the local Bank B working palette'],
  unused: ['Review unused embedded palettes…','Audit sprite, linked palette and authored references before deleting unused embedded rows'],
  deletePalette: ['Stage selected palette deletion…','Review the selected physical palette for deletion in the build plan'],
  duplicates: ['Review exact duplicate palettes…','Choose exact duplicate tables to link or merge after review']
});

const TOOLS = Object.freeze({
  add: ['Add palette…','Choose palette sources for a reviewed Add or Insert plan'],
  change: ['Change palette from file…','Review replacement colors for the selected physical palette'],
  export: ['Save palette as…','Export a copy of the current palette'],
  count: ['Stored color count…','Read the declared count of the exact stored palette'],
  remap: ['Remap palette indexes…','Open the existing Palette Layout remap controls'],
  exchange: ['Exchange selected positions…','Focus the Bank B swap controls'],
  set: ['Set selected colors…','Focus the exact color editor for selected Bank B slots'],
  picker: ['Color picker…','Focus the palette color picker']
});

const SPRITE_LINKS = Object.freeze({
  applyToSprites: ['Apply to sprites…','Review assigning the selected stored palette to exact indexed sprites']
});

function toolbarItems() {
  const items=Object.entries({...TOOLS,...CLEANUP,...SPRITE_LINKS}).map(([id,[label,tooltip]])=>({
    label,tooltip,id:'palette.table.'+id,selector:'[data-palette-table-tool="'+id+'"]',localDispatch:true
  }));
  const cleanupStart=Object.keys(TOOLS).length, linksStart=cleanupStart+Object.keys(CLEANUP).length;
  return [...items.slice(0,cleanupStart),{heading:true,label:'Cleanup'},...items.slice(cleanupStart,linksStart),
    {heading:true,label:'Sprite links'},...items.slice(linksStart)];
}

function installTableTools({doc,post,route,readSession,readBanks}) {
  const owners=[...doc.querySelectorAll('[data-palette-table-tool]')];
  if(!owners.length)return;
  const status=doc.getElementById('paletteTableToolStatus');
  let request=0;
  function show(text,focus=false) {
    status.textContent=text;
    status.hidden=!text;
    if(focus)status.focus();
  }
  function focus(target) {
    if(!target||target.disabled)return false;
    for(let node=target.parentElement;node;node=node.parentElement)if(node.tagName==='DETAILS')node.open=true;
    if(!target.getClientRects().length)return false;
    target.focus();
    return doc.activeElement===target;
  }
  function bankBTarget(id,instruction) {
    route('cs');
    const bank=readBanks();
    if(!bank?.colorsB){
      show('Choose a Bank B palette or clone A into Bank B first.');
      if(!focus(doc.getElementById('bankBSelect')))show(status.textContent,true);
      return;
    }
    if(bank.selection?.bank!=='B'||bank.followA||!bank.selection.indices.length){
      const swatch=doc.querySelector('[data-bank-grid="B"] button[tabindex="0"]');
      show(bank?.followA?'Turn off Link B preview to A before editing Bank B.':'Select the Bank B slots you want to edit.');
      const target=bank?.followA?doc.querySelector('#followBank'):swatch;
      if(!focus(target))show(status.textContent,true);
      return;
    }
    if(!focus(doc.getElementById(id))){show('Open an indexed sprite and its palette banks first.',true);return;}
    show(instruction);
  }
  for(const owner of owners)owner.onclick=()=>{
    const action=owner.dataset.paletteTableTool,session=readSession();
    request++;
    show('');
    if(['add','change','export','count','unused','deletePalette','duplicates','applyToSprites'].includes(action)){
      post('paletteTableTool',{tool:action,request,expectedHash:session.target?.byteHash,
        palette:session.selection?.palette});
      return;
    }
    if(action==='clear'){
      route('cs');
      const bank=doc.querySelector('.bank-editor');
      const reason=bank?.ikemenReviewClearBankB?.();
      if(reason===undefined)show('Open an indexed sprite and its palette banks before clearing Bank B.',true);
      else if(reason)show(reason,true);
    }else if(action==='remap'){
      route('layout');
      const owner=doc.querySelector('[data-body="topology-layout"]');
      const target=owner?.querySelector('#layoutStartSff:not(:disabled),#layoutDestination:not(:disabled),#layoutGrid button:not(:disabled)');
      if(!focus(target))show('Open an exact indexed palette in Palette Layout to review remapping.',true);
    }else if(action==='exchange'){
      bankBTarget('bankPlacementMode','For an exchange, choose Swap within B and enter the destination index. Place selected swatches applies the local edit.');
    }else if(action==='set'){
      bankBTarget('bankExact','Enter exact RGBA or hex for the selected editable Bank B slots.');
    }else if(action==='picker'){
      route('editing');
      if(focus(doc.getElementById('liveColor')))return;
      if(focus(doc.getElementById('indexSlider'))){
        show('Select an unlocked index to use the full preview color picker.');
      }else{
        show('Choose an indexed sprite and an editable or working color to open the picker.',true);
      }
    }
  };
  addEventListener('message',({data})=>{
    if(data?.type!=='paletteTableToolResult'||data.request!==request)return;
    show(data.message,true);
  });
}

function clientScript(){return installTableTools.toString();}
module.exports={TOOLS:{...TOOLS,...CLEANUP,...SPRITE_LINKS},toolbarItems,clientScript};
