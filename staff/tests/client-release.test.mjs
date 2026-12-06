import test from 'node:test';
import assert from 'node:assert/strict';
import {appBuildFromHtml,watchClientRelease} from '../client-release.mjs';
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function fixture({latest='next',save=async()=>true,offline=false}={}){
 const notices=[],navigations=[];
 const element=tag=>({tag,children:[],setAttribute(){},append(...nodes){this.children.push(...nodes);},remove(){notices.splice(notices.indexOf(this),1);}});
 const doc={hidden:false,documentElement:{lang:'ko'},body:{append(n){notices.push(n);}},createElement:element,querySelector(){return notices[0]||null;},addEventListener(){},removeEventListener(){}};
 const win={location:{href:'https://ops.kreamtoronto.com/staff/?keep=1',replace(url){navigations.push(url);}},addEventListener(){},removeEventListener(){},setInterval(){return 1;},clearInterval(){}};
 const stop=watchClientRelease({doc,win,build:'current',prepareRefresh:save,fetcher:async()=>{if(offline)throw Error('offline');return {ok:true,text:async()=>`<script type="module" src="app.mjs?v=${latest}"></script>`};}});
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
import {loadedBuild} from '../client-release.mjs';
test('지금 불러온 app.mjs 버전과 서버 버전이 같으면 안내가 안 떠요 (APP_BUILD를 안 바꿔도)',async()=>{
 const notices=[];
 const doc={hidden:false,documentElement:{lang:'ko'},body:{append(n){notices.push(n);}},createElement:()=>({children:[],setAttribute(){},append(){}}),querySelector(){return notices[0]||null;},querySelectorAll:()=>[{getAttribute:()=> 'install.mjs?v=x'},{getAttribute:()=> 'app.mjs?v=20261205-menu-connect-only'}],addEventListener(){},removeEventListener(){}};
 assert.equal(loadedBuild(doc),'20261205-menu-connect-only');
 const win={location:{href:'https://ops.kreamtoronto.com/staff/'},addEventListener(){},removeEventListener(){},setInterval(){return 1;},clearInterval(){}};
 const stop=watchClientRelease({doc,win,fetcher:async()=>({ok:true,text:async()=>'<script type="module" src="app.mjs?v=20261205-menu-connect-only"></script>'})});
 await settle();assert.equal(notices.length,0);stop();
 assert.equal(loadedBuild({querySelectorAll:()=>[]}),null);
});
