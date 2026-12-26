'use strict';

// Images & Templates comparison board. Pictures are read inside the page for
// looking at only: nothing is posted to the host, staged or written.
const BOARD_LIMIT = 24;
const BOARD_MAX_BYTES = 20 * 1024 * 1024;

function styles() {
  return `.image-board .image-board-hint {
  flex-basis: 100%;
  margin: 6px 2px 0;
  color: var(--vscode-descriptionForeground, #6c7076);
  font-size: var(--vscode-font-size, 12px);
  line-height: 1.4;
  white-space: normal;
  overflow-wrap: break-word;
}
.image-board .board-tools,.image-board .board-links{display:flex;flex-wrap:wrap;gap:5px;align-items:center;margin:5px 0}.image-board .board-images{display:grid;grid-template-columns:repeat(auto-fill,minmax(var(--board-size,240px),1fr));gap:8px}.image-board figure{margin:0;border:1px solid var(--vscode-panel-border,#888);padding:5px;min-width:0}.image-board .board-picture{overflow:auto;height:var(--board-size,240px);background:repeating-conic-gradient(#8884 0 25%,transparent 0 50%) 0 0/12px 12px}.image-board img{display:block;image-rendering:pixelated;width:100%;height:100%;object-fit:contain}.image-board.actual-size img{width:auto;height:auto;object-fit:none}.image-board figcaption{overflow-wrap:anywhere}`;
}

function clientScript() {
  return `
const paletteBoard={images:[],size:240,actual:false,status:''};
const boardItems=new WeakMap();
const paletteBoardLimit=${BOARD_LIMIT},paletteBoardMaxBytes=${BOARD_MAX_BYTES};
function addBoardFiles(files){
  const skipped=[];
  for(const file of files){
    if(!/^image\\//.test(file.type)){skipped.push(file.name+' is not an image');continue}
    if(file.size>paletteBoardMaxBytes){skipped.push(file.name+' is over 20 MB');continue}
    if(paletteBoard.images.length>=paletteBoardLimit){skipped.push(file.name+' exceeds '+paletteBoardLimit+' pictures');continue}
    const item={name:file.name,url:'',detail:'Loading…'};paletteBoard.images.push(item);
    const reader=new FileReader();
    reader.onload=()=>{item.url=String(reader.result);const probe=new Image();probe.onload=()=>{item.detail=probe.naturalWidth+' × '+probe.naturalHeight;drawImageBoard()};probe.onerror=()=>{item.detail='This format cannot be shown here. Use Contact sheet & source colors.';drawImageBoard()};probe.src=item.url;drawImageBoard()};
    reader.onerror=()=>{item.detail='Could not read this file.';drawImageBoard()};
    reader.readAsDataURL(file);
  }
  paletteBoard.status=skipped.join('; ');drawImageBoard();
}
function boardButton(text,run,disabled){const button=document.createElement('button');button.type='button';button.textContent=text;button.onclick=run;button.disabled=Boolean(disabled);return button}
function drawImageBoard(removedNeighbor, scrollToFocus=false){
  const board=sections.querySelector('.image-board');if(!board)return;
  board.classList.toggle('actual-size',paletteBoard.actual);board.style.setProperty('--board-size',paletteBoard.size+'px');
  const grid=board.querySelector('.board-images');
  const active=document.activeElement,focusedFigure=grid.contains(active)?active.closest('figure'):null;
  const focusedItem=focusedFigure?boardItems.get(focusedFigure):null;
  const control=focusedFigure?active.dataset.boardControl:null;
  const focusItem=removedNeighbor===undefined?focusedItem:removedNeighbor;
  let focusTarget=null;
  grid.textContent='';
  board.querySelector('[role="status"]').textContent=paletteBoard.status||(paletteBoard.images.length?paletteBoard.images.length+' picture(s). Viewing only; no file is changed.':'Compare two or more images.');
  paletteBoard.images.forEach((item,at)=>{
    const figure=document.createElement('figure'),picture=document.createElement('div'),caption=document.createElement('figcaption'),tools=document.createElement('div');
    boardItems.set(figure,item);
    picture.className='board-picture';picture.tabIndex=0;picture.dataset.boardControl='picture';if(item.url){const image=document.createElement('img');image.src=item.url;image.alt=item.name;picture.append(image)}
    caption.textContent=item.name+' · '+item.detail;tools.className='board-tools';
    const move=step=>()=>{const[moved]=paletteBoard.images.splice(at,1);paletteBoard.images.splice(at+step,0,moved);drawImageBoard(undefined,true)};
    const earlier=boardButton('◀ Earlier',move(-1),at===0),later=boardButton('Later ▶',move(1),at===paletteBoard.images.length-1);
    const remove=boardButton('Remove',()=>{
      const restore=document.activeElement===remove;
      paletteBoard.images.splice(at,1);
      paletteBoard.status='';
      drawImageBoard(restore?(paletteBoard.images[at]||paletteBoard.images.at(-1)||null):undefined,restore);
    });
    earlier.dataset.boardControl='earlier';later.dataset.boardControl='later';remove.dataset.boardControl='remove';
    tools.append(earlier,later,remove);
    if(item===focusItem){
      const previous=control==='earlier'?earlier:control==='later'?later:control==='remove'?remove:picture;
      focusTarget=previous.disabled?([earlier,later].find(button=>!button.disabled)||picture):previous;
    }
    figure.append(picture,caption,tools);grid.append(figure);
  });
  if(focusedItem) (focusTarget||board.querySelector('[data-board-add]'))?.focus({preventScroll:!scrollToFocus});
}
function placeImageBoard(){
  const panel=sections.querySelector('.workflow-panel');
  if(!panel||paletteRoute!=='images'||document.body.dataset.paletteGroup!=='board')return;
  panel.querySelector(':scope > .image-board')?.remove();
  const board=document.createElement('section');board.className='image-board';board.setAttribute('aria-label','Image comparison board');
  const tools=document.createElement('div');tools.className='board-tools';
  const input=document.createElement('input');input.type='file';input.accept='image/*';input.multiple=true;input.hidden=true;input.id='boardFiles';
  input.onchange=()=>{addBoardFiles([...input.files]);input.value=''};
  const size=document.createElement('select');size.setAttribute('aria-label','Comparison size');
  for(const value of [160,240,360,512]){const option=document.createElement('option');option.value=String(value);option.textContent=value+' px';size.append(option)}
  size.value=String(paletteBoard.size);size.onchange=()=>{paletteBoard.size=Number(size.value);drawImageBoard()};
  const actual=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=paletteBoard.actual;check.onchange=()=>{paletteBoard.actual=check.checked;drawImageBoard()};actual.append(check,' Actual pixels');
  const add=boardButton('Add image files…',()=>input.click());add.dataset.boardAdd='';
  tools.append(add,input,size,actual,boardButton('Clear board',()=>{paletteBoard.images.length=0;paletteBoard.status='';drawImageBoard()}));
  const hint = document.createElement('p');
  hint.className = 'image-board-hint';
  hint.id = 'image-board-hint';
  hint.textContent = 'Hold Shift while dropping images here from Windows Explorer, or choose Add image files… to preview them. Files stay unchanged.';
  tools.append(hint);
  add.setAttribute('aria-describedby', hint.id);
  board.setAttribute('aria-describedby', hint.id);
  const status=document.createElement('p');status.className='muted';status.setAttribute('role','status');
  const grid=document.createElement('div');grid.className='board-images';
  const links=document.createElement('nav');links.className='board-links';links.setAttribute('aria-label','Work with these images');
  links.append(boardButton('Contact sheet & source colors',()=>setPaletteRoute('images','sources')),boardButton('Make / edit template',()=>setPaletteRoute('images','template')),boardButton('Palette family & image sync',()=>setPaletteRoute('images','family')),boardButton('Image cleanup',()=>setPaletteRoute('images','clean')),boardButton('Gallery sync (Library & batch)',()=>setPaletteRoute('library')),boardButton('Character-folder sync (Palette management)',()=>setPaletteRoute('editing','management')));
  board.addEventListener('dragover',event=>{if([...event.dataTransfer.types].includes('Files'))event.preventDefault()});
  board.addEventListener('drop',event=>{if(!event.dataTransfer.files.length)return;event.preventDefault();event.stopPropagation();addBoardFiles([...event.dataTransfer.files])});
  board.append(tools,status,grid,links);panel.append(board);drawImageBoard();
}
const boardPlaceRoute=placePaletteRoute;
placePaletteRoute=()=>{boardPlaceRoute();placeImageBoard()};
`;
}

module.exports = { BOARD_LIMIT, styles, clientScript };
