'use strict';
function runtime(){
  const activation=event=>event?.key===' '||event?.key==='Enter';
  function bind(control,showOriginal,restoreDraft){
    if(!control||typeof showOriginal!=='function'||typeof restoreDraft!=='function')throw new Error('A/B hold control requires one control and two view callbacks.');
    control.onpointerdown=event=>{event?.preventDefault?.();control.setAttribute?.('data-palette-viewport-restore-focus','');try{control.focus?.({preventScroll:true})}finally{control.removeAttribute?.('data-palette-viewport-restore-focus')}control.setPointerCapture?.(event.pointerId);showOriginal()};
    // Showing Original can scroll this button away from a resting mouse. That must not end a hold made with the keyboard.
    let byKey=false;
    const pointerEnded=event=>{if(!byKey)restoreDraft(event)};
    control.onpointerup=control.onpointercancel=control.onpointerleave=control.onlostpointercapture=pointerEnded;
    control.onkeydown=event=>{if(activation(event)){event.preventDefault?.();byKey=true;showOriginal()}};
    control.onkeyup=event=>{if(activation(event)){event.preventDefault?.();byKey=false;restoreDraft()}};
    control.onblur=event=>{byKey=false;restoreDraft(event)};
    return restoreDraft;
  }
  return{bind};
}
module.exports={runtime};
