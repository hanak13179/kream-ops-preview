import test from 'node:test';
import assert from 'node:assert/strict';
import {appBuildFromHtml,appBuildFromUrl,watchClientRelease} from '../client-release.mjs';
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function fixture({latest='next',build='current',save=async()=>true,offline=false,isEligible=()=>true}={}){
 const notices=[],navigations=[];
 const element=tag=>({tag,children:[],setAttribute(){},append(...nodes){this.children.push(...nodes);},remove(){notices.splice(notices.indexOf(this),1);}});
 const doc={hidden:false,documentElement:{lang:'ko'},body:{append(n){notices.push(n);}},createElement:element,querySelector(){return notices[0]||null;},addEventListener(){},removeEventListener(){}};
 const win={location:{href:'https://ops.kreamtoronto.com/staff/?keep=1',replace(url){navigations.push(url);}},addEventListener(){},removeEventListener(){},setInterval(){return 1;},clearInterval(){}};
 const stop=watchClientRelease({doc,win,build,isEligible,prepareRefresh:save,fetcher:async()=>{if(offline)throw Error('offline');return {ok:true,text:async()=>`<script type="module" src="app.mjs?v=${latest}"></script>`};}});
 return {notices,navigations,stop};
}
test('reads the main application build and ignores unrelated assets or malformed HTML',()=>{
 assert.equal(appBuildFromHtml('<script src="install.mjs?v=x"></script><script type="module" src="app.mjs?v=release-2"></script>'),'release-2');
 assert.equal(appBuildFromHtml('<html>offline</html>'),null);
});
test('a new release never reloads automatically or while changes cannot be saved',async()=>{
 const f=fixture({save:async()=>false});await settle();assert.equal(f.notices.length,1);assert.equal(f.navigations.length,0);
 await f.notices[0].children[2].onclick();assert.equal(f.navigations.length,0);f.stop();
});
test('reload follows successful saving and preserves the current URL parameters',async()=>{
 let saved=false;const f=fixture({save:async()=>{saved=true;return true;}});await settle();
 await f.notices[0].children[2].onclick();assert.equal(saved,true);assert.match(f.navigations[0],/keep=1&ops-release=next/);f.stop();
});
test('unchanged builds and offline checks do not interrupt ordering',async()=>{
 for(const options of [{latest:'current'},{offline:true}]){const f=fixture(options);await settle();assert.equal(f.notices.length,0);assert.equal(f.navigations.length,0);f.stop();}
});

test('the running module URL is the build; a refreshed current release never repeats the notice',async()=>{
 for(const build of ['20261205-menu-connect-only','future-release-42']){
  const html=`<script type="module" src="app.mjs?v=${build}"></script>`;
  const runtimeBuild=appBuildFromUrl(new URL(`app.mjs?v=${build}`,'https://ops.kreamtoronto.com/staff/').href);
  assert.equal(runtimeBuild,appBuildFromHtml(html));
  const f=fixture({build:runtimeBuild,latest:build});await settle();assert.equal(f.notices.length,0);f.stop();
 }
 assert.equal(appBuildFromUrl('not a URL'),null);
 const unknown=fixture({build:null});await settle();assert.equal(unknown.notices.length,0);unknown.stop();
});
test('login and recovery screens do not check or show release notices; sign-out removes an existing notice',async()=>{
 let signedIn=false;
 const f=fixture({isEligible:()=>signedIn});await settle();assert.equal(f.notices.length,0);
 signedIn=true;await f.stop.check();assert.equal(f.notices.length,1);
 signedIn=false;await f.stop.check();assert.equal(f.notices.length,0);f.stop();
});
test('a release check finishing after sign-out cannot show a notice',async()=>{
 let eligible=true,resolveResponse;
 const f=fixture({isEligible:()=>eligible});await settle();f.stop();
 // Exercise the in-flight response against the actual watcher with a deferred fetch.
 const notices=[],el=()=>({setAttribute(){},append(){},remove(){}});
 const doc={hidden:false,body:{append:n=>notices.push(n)},documentElement:{lang:'ko'},querySelector:()=>null,createElement:el,addEventListener(){},removeEventListener(){}};
 const win={location:{href:'https://ops.kreamtoronto.com/staff/'},addEventListener(){},removeEventListener(){},setInterval(){return 1;},clearInterval(){}};
 const stop=watchClientRelease({doc,win,build:'old',isEligible:()=>eligible,fetcher:()=>new Promise(resolve=>{resolveResponse=resolve;})});
 eligible=false;resolveResponse({ok:true,text:async()=>'<script src="app.mjs?v=new"></script>'});await settle();
 assert.equal(notices.length,0);stop();
});
