import test from 'node:test';import assert from 'node:assert/strict';
import {accessPayload,accountKind} from '../accounts.mjs';import {navigationGroups,visiblePages} from '../access.mjs';
test('account assignments scope stores and never offer owner promotion',()=>{const a={user_id:'test',role:'employee',permission_revision:0};assert.throws(()=>accessPayload(a,'owner',[],true));assert.throws(()=>accessPayload(a,'manager',[],true));assert.deepEqual(accessPayload(a,'general_manager',['midland'],true).store_keys,[]);assert.deepEqual(accessPayload(a,'midland_owner',['finch'],true).store_keys,['midland']);assert.deepEqual(accessPayload(a,'factory_manager',['finch'],true).store_keys,[]);assert.throws(()=>accessPayload({...a,role:'owner'},'employee',['finch'],false));assert.equal(accountKind({role:'manager',general_manager:true}),'general_manager');assert.equal(accountKind({role:'factory',factory_manager:true}),'factory_manager');});
test('account administration stays hidden for staff and allows scoped Midland administrators',()=>{const pages=[['accounts'],['overview']];assert.ok(navigationGroups(pages,'owner').flatMap(g=>g.pages).some(p=>p[0]==='accounts'));for(const r of ['employee','factory_staff','factory_manager'])assert.ok(!visiblePages(r).includes('accounts'));assert.ok(visiblePages('midland_owner').includes('accounts'));});
import {renderAccounts,clearAccountState,hasAccountEdits} from '../accounts.mjs';
test('owner assignment form sends scoped revisioned RPC, supports cancellation, and stays hidden for managers',async()=>{
 clearAccountState();const nodes=new Map(),node=s=>{if(!nodes.has(s))nodes.set(s,{innerHTML:'',textContent:'',isConnected:true,querySelector:k=>node(k),querySelectorAll:()=>[],scrollIntoView(){}});return nodes.get(s);};const host=node('host'),calls=[];const account={user_id:'pending',email:'staff@example.invalid',display_name:'Pending',role:'employee',active:false,store_ids:[],permission_revision:0};
 const db={rpc:async(name,args)=>{calls.push({name,args});return {data:name==='kream_list_accounts'?[account]:null,error:null};}};const c={profile:{role:'owner',active:true},preview:false,t:(ko)=>ko,esc:v=>String(v??''),db,act:async f=>f(),say(){},stores:[{id:'finch',name:'Finch'}],lang:'ko'};
 const previous=globalThis.confirm;globalThis.confirm=()=>true;
 try{renderAccounts(host,c);await new Promise(resolve=>setImmediate(resolve));assert.match(host.innerHTML,/staff@example.invalid/);
 // Open through the same handler binding used by the browser.
 const edit={dataset:{editAccount:'pending'}};host.querySelectorAll=s=>s==='[data-edit-account]'?[edit]:[];renderAccounts(host,c);edit.onclick();assert.match(node('#accountEditor').innerHTML,/id="accessForm"/);
 node('#accessKind').onchange({target:{value:'general_manager'}});assert.ok(hasAccountEdits());node('#accessEnabled').onchange({target:{checked:true}});
 await node('#accessForm').onsubmit({preventDefault(){}});await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(calls.find(x=>x.name==='kream_assign_access').args,{target_user:'pending',access_kind:'general_manager',store_keys:[],enabled:true,expected_revision:0});assert.equal(hasAccountEdits(),false);
 renderAccounts(host,{...c,profile:{role:'employee',active:true}});assert.equal(host.innerHTML,'');
 }finally{globalThis.confirm=previous;clearAccountState();}
});
test('store manager can approve a requested location and remove access without role editing',async()=>{
 clearAccountState();const nodes=new Map();const node=s=>{if(!nodes.has(s))nodes.set(s,{innerHTML:'',textContent:'',isConnected:true,querySelector:k=>node(k),querySelectorAll:()=>[],scrollIntoView(){}});return nodes.get(s);};const host=node('host'),approve={dataset:{approveRequest:'request-finch'}},block={dataset:{blockAccount:'employee'}},calls=[];
 const account={user_id:'employee',email:'employee@example.invalid',display_name:'Employee',role:'employee',email_confirmed:true,active:true,store_ids:['finch'],permission_revision:3,requests:[{id:'request-finch',location_key:'finch',status:'pending'}]};
 host.querySelectorAll=s=>s==='[data-approve-request]'?[approve]:s==='[data-block-account]'?[block]:[];
 const c={profile:{role:'manager',active:true},preview:false,t:ko=>ko,esc:v=>String(v??''),db:{rpc:async(name,args)=>{calls.push({name,args});return {data:name==='kream_list_accounts'?[account]:null,error:null};}},act:f=>f(),say(){},stores:[{id:'finch',name:'Finch'}],lang:'ko'};
 const oldConfirm=globalThis.confirm;globalThis.confirm=()=>true;
 try{renderAccounts(host,c);await new Promise(r=>setImmediate(r));assert.match(host.innerHTML,/data-approve-request="request-finch"/);assert.doesNotMatch(host.innerHTML,/data-edit-account=/);assert.match(host.innerHTML,/내 매장에서 빼기/);
 await approve.onclick();await new Promise(r=>setImmediate(r));assert.deepEqual(calls.find(c=>c.name==='kream_review_workplace').args,{request_key:'request-finch',approve:true});
 renderAccounts(host,c);await new Promise(r=>setImmediate(r));await block.onclick();await new Promise(r=>setImmediate(r));assert.deepEqual(calls.find(c=>c.name==='kream_block_access').args,{target_user:'employee',expected_revision:3});
 }finally{globalThis.confirm=oldConfirm;clearAccountState();}
});

import {accountStatus,accountLocation,groupAccounts} from '../accounts.mjs';
test('access status separates disabled accounts from pending requests and keeps each person in one workplace group',()=>{
 const base={role:'employee',active:true,requests:[]};
 const accounts=[
  {...base,user_id:'one',display_name:'Single',store_ids:['finch','finch']},
  {...base,user_id:'two',display_name:'Multiple',store_ids:['finch','downtown']},
  {...base,user_id:'combined',role:'manager_factory',store_ids:['finch']},
  {...base,user_id:'factory',role:'factory_staff',store_ids:[]},
  {...base,user_id:'all',role:'manager',general_manager:true,store_ids:[]},
  {...base,user_id:'midland',role:'midland_owner',store_ids:[]},
  {...base,user_id:'new',active:false,store_ids:[],requests:[{status:'pending',location_key:'downtown'}]},
  {...base,user_id:'blocked',access_blocked:true,store_ids:['finch'],requests:[{status:'pending',location_key:'midland'}]},
  {...base,user_id:'disabled',active:false,store_ids:['finch'],last_change:{at:'2026-11-24'}},
  {...base,user_id:'unassigned',store_ids:[]}
 ];
 const sections=groupAccounts(accounts,[{id:'finch'},{id:'downtown'},{id:'midland'}]);
 assert.deepEqual(sections.map(s=>s.status),['pending','enabled','disabled']);
 const flattened=sections.flatMap(s=>s.groups.flatMap(g=>g.accounts));assert.equal(flattened.length,accounts.length);assert.equal(new Set(flattened.map(a=>a.user_id)).size,accounts.length);
 assert.equal(accountLocation(accounts[0]),'finch');assert.equal(accountLocation(accounts[1]),'multiple');assert.equal(accountLocation(accounts[2]),'multiple');assert.equal(accountLocation(accounts[3]),'factory');assert.equal(accountLocation(accounts[4]),'all');assert.equal(accountLocation(accounts[5]),'midland');assert.equal(accountLocation(accounts[6]),'downtown');assert.equal(accountStatus(accounts[7]),'disabled');assert.equal(accountStatus(accounts[8]),'disabled');assert.equal(accountLocation(accounts[9]),'unassigned');
 assert.deepEqual(sections.find(s=>s.status==='disabled').groups[0].accounts.map(a=>a.user_id).sort(),['blocked','disabled']);
});
test('approval requests keep their top-level folder even when no requests are pending',()=>{
 const groups=groupAccounts([{user_id:'a',role:'employee',active:true,store_ids:['finch'],requests:[]}]);
 assert.equal(groups[0].status,'pending');assert.equal(groups[0].groups.length,0);assert.equal(groups[1].status,'enabled');
});

import {workplaceAccessKind} from '../accounts.mjs';
test('store and factory roles are independent and require explicit manager choices',()=>{
 const cases=[['employee',false,'employee_factory'],['employee',true,'employee_factory_manager'],['manager',false,'manager_factory_staff'],['manager',true,'manager_factory']];
 for(const [base,fm,kind] of cases){assert.equal(workplaceAccessKind(base,['finch'],true,fm),kind);const payload=accessPayload({user_id:'a',role:'employee'},kind,['finch','downtown'],true);assert.deepEqual(payload.store_keys,['finch','downtown']);assert.equal(accountKind({role:'factory',factory_manager:fm,store_manager:base==='manager',store_ids:['finch']}),kind);const pages=visiblePages(kind);assert.ok(pages.includes('order')&&pages.includes('receiving')&&pages.includes('dispatch'));assert.equal(pages.includes('purchases'),fm);assert.equal(pages.includes('daily'),base==='manager');}
 assert.equal(workplaceAccessKind('employee',[],true,false),'factory_staff');assert.equal(workplaceAccessKind('employee',[],true,true),'factory_manager');assert.equal(workplaceAccessKind('employee',['finch'],false,false),'employee');assert.equal(workplaceAccessKind('midland_owner',['midland'],true,true),'midland_owner');
});
test('초대하기: 계정 관리자는 공장·매니저까지, 매장 매니저는 자기 매장 직원만 · 이메일·장소 확인',async()=>{
 const mk=profile=>{clearAccountState();const nodes=new Map(),node=s=>{if(!nodes.has(s))nodes.set(s,{innerHTML:'',textContent:'',value:'',isConnected:true,querySelector:k=>node(k),querySelectorAll:()=>[],scrollIntoView(){}});return nodes.get(s);};const host=node('host'),calls=[];
  const c={profile,preview:false,t:ko=>ko,esc:v=>String(v??''),db:{rpc:async(name,args)=>{calls.push({name,args});return {data:name==='kream_list_accounts'?[]:name==='kream_invite_access'?'invited':name==='kream_list_invites'?[]:null,error:null};}},act:f=>f(),say(){},stores:[{id:'finch',name:'Finch'},{id:'midland',name:'Midland'}],lang:'ko'};return {host,node,calls,c};};
 const oldConfirm=globalThis.confirm;globalThis.confirm=()=>true;
 try{
  let x=mk({role:'manager',active:true,account_admin:true});renderAccounts(x.host,x.c);await new Promise(r=>setImmediate(r));
  assert.match(x.host.innerHTML,/data-invite-place="factory"/);assert.match(x.host.innerHTML,/data-invite-kind="manager"/);assert.doesNotMatch(x.host.innerHTML,/data-invite-place="midland"/);
  assert.match(x.host.innerHTML,/들어오고 싶어요|우리 직원|아직|명/);
  // 이메일 없이 보내면 안내만
  x.node('#inviteEmail').value='';await x.node('#inviteSend').onclick();assert.match(x.node('#inviteMsg').textContent,/이메일/);
  // 장소 없이
  x.node('#inviteEmail').value='new@example.com';await x.node('#inviteSend').onclick();assert.match(x.node('#inviteMsg').textContent,/어디로/);
  // 장소 고르고 보내기
  const place={dataset:{invitePlace:'factory'}};x.host.querySelectorAll=s=>s==='[data-invite-place]'?[place]:[];renderAccounts(x.host,x.c);place.onclick();
  x.node('#inviteEmail').value='New@Example.com';await x.node('#inviteSend').onclick();await new Promise(r=>setImmediate(r));
  assert.deepEqual(x.calls.find(k=>k.name==='kream_invite_access').args,{target_email:'new@example.com',locations:['factory'],invite_kind:'employee'});
  x=mk({role:'manager',active:true});renderAccounts(x.host,x.c);await new Promise(r=>setImmediate(r));
  assert.doesNotMatch(x.host.innerHTML,/data-invite-place="factory"/);assert.doesNotMatch(x.host.innerHTML,/data-invite-kind="manager"/);assert.match(x.host.innerHTML,/data-invite-place="finch"/);
 }finally{globalThis.confirm=oldConfirm;clearAccountState();}
});
