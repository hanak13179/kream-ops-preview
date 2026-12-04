// Playback keeps running while its temporary setup controls are hidden.
export function createPlayerChrome({render, target, delay=5000, schedule=setTimeout, cancel=clearTimeout}){
 let playing=false, visible=true, timer=null, disposed=false;
 const clear=()=>{if(timer!==null)cancel(timer);timer=null;};
 const show=()=>{if(disposed)return;clear();visible=true;render(true);if(playing)timer=schedule(()=>{timer=null;if(disposed||!playing)return;visible=false;render(false);},delay);};
 const events=['keydown','pointerdown','pointermove','touchstart'];
 for(const event of events)target?.addEventListener(event,show,{passive:true,capture:true});
 render(true);
 return {
  setPlaying(value){if(disposed)return;const next=Boolean(value);if(next===playing)return;playing=next;show();},
  wake:show,
  get visible(){return visible;},
  dispose(){disposed=true;clear();for(const event of events)target?.removeEventListener(event,show,{capture:true});}
 };
}
