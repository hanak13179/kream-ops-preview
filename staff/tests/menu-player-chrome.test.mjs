import test from 'node:test';
import assert from 'node:assert/strict';
import {createPlayerChrome} from '../menu-tv/player-chrome.mjs';

function fixture(){
 let now=0,nextId=0;const timers=new Map(),views=[],target=new EventTarget();
 const chrome=createPlayerChrome({target,render:value=>views.push(value),schedule:(fn,ms)=>{const id=++nextId;timers.set(id,{at:now+ms,fn});return id;},cancel:id=>timers.delete(id)});
 const tick=ms=>{now+=ms;for(const [id,t] of [...timers])if(t.at<=now){timers.delete(id);t.fn();}};
 return {chrome,target,views,tick,timers};
}
test('setup stays visible; playback hides controls after five seconds and slide changes do not wake them',()=>{
 const f=fixture();f.tick(20000);assert.equal(f.chrome.visible,true);
 f.chrome.setPlaying(true);f.tick(4999);assert.equal(f.chrome.visible,true);
 f.chrome.setPlaying(true);f.tick(1);assert.equal(f.chrome.visible,false);
 f.chrome.setPlaying(true);assert.equal(f.chrome.visible,false);
 f.chrome.dispose();
});
test('remote keys, pointer and touch wake controls, extend the timeout, then hide again',()=>{
 const f=fixture();f.chrome.setPlaying(true);f.tick(5000);
 for(const type of ['keydown','pointerdown','pointermove','touchstart']){
  f.target.dispatchEvent(new Event(type));assert.equal(f.chrome.visible,true);
  f.tick(4000);f.target.dispatchEvent(new Event(type));f.tick(4000);assert.equal(f.chrome.visible,true);
  f.tick(1000);assert.equal(f.chrome.visible,false);assert.equal(f.timers.size,0);
 }
 f.chrome.dispose();
});
test('connection notices restore persistent controls and teardown removes timers/listeners',()=>{
 const f=fixture();f.chrome.setPlaying(true);f.tick(5000);assert.equal(f.chrome.visible,false);
 f.chrome.setPlaying(false);f.tick(30000);assert.equal(f.chrome.visible,true);assert.equal(f.timers.size,0);
 f.chrome.setPlaying(true);f.chrome.dispose();assert.equal(f.timers.size,0);
 const n=f.views.length;f.target.dispatchEvent(new Event('keydown'));f.chrome.wake();f.tick(30000);assert.equal(f.views.length,n);
});
