'use strict';

const entries = [
  ['add','Add Sprites\u2026'],
  ['replace','Replace image\u2026'],
  ['duplicate','Duplicate Sprite\u2026'],
  ['delete','Delete this sprite\u2026'],
  ['editor','Open image editor'],
  ['shader','Shader preview'],
  ['uses','View uses in AIR\u2026'],
  ['air','Create / append AIR from marked\u2026'],
  ['mark','Mark / unmark'],
  ['visible','Mark Visible'],
  ['invert','Invert visible marks'],
  ['movement','Move sprite / layer\u2026']
];

const styles = () => `
.sff-sprite-context{inset:auto;margin:0;position:fixed;box-sizing:border-box;padding:3px;overflow:auto;min-width:min(185px,calc(100vw - 8px));max-width:calc(100vw - 8px);border:1px solid var(--vscode-menu-border,var(--vscode-panel-border));background:var(--vscode-menu-background,var(--vscode-editor-background));color:var(--vscode-menu-foreground,var(--vscode-foreground));box-shadow:0 3px 12px #0005}
.sff-sprite-context .sff-context-sprite-identity{padding:3px 8px;border-bottom:1px solid var(--vscode-menu-separatorBackground,var(--vscode-panel-border));font-weight:600}
.sff-sprite-context button{display:block;text-align:start;width:100%;padding:3px 8px;min-height:24px;white-space:normal;background:transparent;color:inherit;border:0}
.sff-sprite-context button:focus,.sff-sprite-context button:hover{background:var(--vscode-menu-selectionBackground,var(--vscode-list-activeSelectionBackground));color:var(--vscode-menu-selectionForeground,var(--vscode-list-activeSelectionForeground));outline:1px solid var(--vscode-focusBorder);outline-offset:-1px}
.sff-sprite-context [aria-disabled="true"]{opacity:.58}
.sff-sprite-context [aria-checked="true"]::after{content:"\u2713";margin-inline-start:.5em}
.sff-sprite-context [data-sff-sprite-context-action="movement"]{border-top:1px solid var(--vscode-menu-separatorBackground,var(--vscode-panel-border));margin-top:3px}
`;

function install(entries, { current, present, reason, prepare, activate, report }) {
  const menu = document.createElement('div');
  menu.className = 'sff-sprite-context';
  menu.setAttribute('popover','auto');
  menu.setAttribute('role','menu');
  menu.setAttribute('aria-label','Sprite actions');
  const identity=document.createElement('div');
  identity.id='sffSpriteContextIdentity';
  identity.className='sff-context-sprite-identity';
  menu.append(identity);
  document.body.append(menu);

  let context;
  const snapshot=sprite=>sprite&&{index:sprite.index,group:sprite.group,number:sprite.number};
  const available=node=>Boolean(node?.isConnected&&node.getClientRects().length);
  const anchorOf=()=>context.row?context.row.findAnchor():context.anchor;
  const restoreFocus=()=>{
    const anchor=anchorOf();
    const target=available(anchor)?anchor:context.row?.fallback();
    if(available(target))target.focus();
  };
  const sinceOpen = () => {
    const selected = current();
    const previous=context.priorSelection;
    return selected?.index===previous?.index&&selected?.group===previous?.group&&selected?.number===previous?.number;
  };
  const isOpen = () => menu.matches(':popover-open');
  const options = entries.map(([id,label])=>{
    const button=document.createElement('button');
    button.type='button';
    button.tabIndex=-1;
    button.dataset.sffSpriteContextAction=id;
    button.setAttribute('role','menuitem');
    button.textContent=label;
    menu.append(button);
    return {id,button};
  });

  function sync() {
    for(const {id,button} of options){
      const {label,checked}=present(id,context.sprite)||{};
      if(label)button.textContent=label;
      if(checked!==undefined){
        button.setAttribute('role','menuitemcheckbox');
        button.setAttribute('aria-checked',String(checked));
      }
      const issue=reason(id,context?.sprite);
      button.setAttribute('aria-disabled',String(Boolean(issue)));
      if(issue){button.title=issue;button.setAttribute('aria-description',issue);}
      else{button.removeAttribute('title');button.removeAttribute('aria-description');}
    }
  }

  function place() {
    const {x,y} = context;
    menu.style.maxHeight=Math.max(24,innerHeight-8)+'px';
    menu.style.left=Math.max(4,Math.min(x,innerWidth-menu.offsetWidth-4))+'px';
    menu.style.top=Math.max(4,Math.min(y,innerHeight-menu.offsetHeight-4))+'px';
  }

  function dismiss(restore) {
    if(!isOpen())return;
    menu.hidePopover();
    if(restore)restoreFocus();
  }

  for(const {id,button} of options)button.onclick=()=>{
    if(!isOpen())return;
    if(!sinceOpen()){
      dismiss(true);
      return report('The selected sprite changed. Open Sprite actions again.');
    }
    if(context.row&&!available(anchorOf())){
      dismiss(true);
      return report('That sprite row is no longer visible. Reopen Sprite actions from a visible row.');
    }
    sync();
    if(button.getAttribute('aria-disabled')==='true')return report(reason(id,context.sprite));
    const issue=prepare(id,context.sprite);
    if(issue){dismiss(true);return report(issue);}
    const chosen=context;
    dismiss(true);
    activate(id,chosen,restoreFocus);
  };
  menu.onkeydown=event=>{
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();dismiss(true);return;}
    if(event.key==='Tab'){dismiss(true);return;}
    const at=options.findIndex(({button})=>button===document.activeElement),size=options.length;
    const next={ArrowDown:(at+1)%size,ArrowUp:(at+size-1)%size,Home:0,End:size-1}[event.key];
    if(next===undefined)return;
    event.preventDefault();
    event.stopPropagation();
    options[next].button.focus();
  };
  addEventListener('resize',()=>{if(isOpen())place();});

  return (anchor,event,row)=>{
    if(document.body.inert)return false;
    if(isOpen())dismiss(false);
    const priorSelection=snapshot(current()),sprite=row?snapshot(row.sprite):priorSelection;
    const bounds=anchor.getBoundingClientRect();
    const pointer=Number.isFinite(event?.clientX)&&Number.isFinite(event?.clientY)&&(event.clientX!==0||event.clientY!==0);
    // Opening a row menu never changes the current selection or the marks.
    context={sprite,priorSelection,anchor,row,
      x:pointer?event.clientX:bounds.left+Math.min(bounds.width/2,24),
      y:pointer?event.clientY:bounds.bottom};
    identity.hidden=!row;
    identity.textContent=row?'Sprite '+sprite.group+','+sprite.number+' \u00b7 physical index '+sprite.index:'';
    if(row)menu.setAttribute('aria-describedby',identity.id);else menu.removeAttribute('aria-describedby');
    sync();
    menu.showPopover();
    place();
    options[0].button.focus();
    return true;
  };
}

const clientScript = () => '('+install.toString()+')('+JSON.stringify(entries)+',spriteContextRoutes)';
module.exports = { styles, clientScript };
