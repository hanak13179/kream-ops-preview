import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import vm from 'node:vm';
const source=readFileSync(new URL('../app.mjs',import.meta.url),'utf8');
function harness(){const calls=[];const c=vm.createContext({store:'finch',date:'2026-12-02',user:{id:'one'},salesMinimums:[],salesMinimumKey:'',salesMinimumRequest:0,db:{rpc:(n,args)=>new Promise(resolve=>calls.push({args,resolve}))}});vm.runInContext(source.match(/function salesFor\(id\)\{[^\n]+/)[0]+'\n'+source.match(/async function loadSalesMinimums\(\)\{[^\n]+/)[0],c);return {c,calls};}
test('a late response from another store cannot replace current sales recommendations',async()=>{
 const {c,calls}=harness();const a=c.loadSalesMinimums();c.store='downtown';const b=c.loadSalesMinimums();calls[1].resolve({data:[{product_id:'cake',base:2}]});await b;calls[0].resolve({data:[{product_id:'cake',base:99}]});await a;assert.equal(c.salesFor('cake').base,2);
 c.date='2026-12-03';assert.equal(c.salesFor('cake'),null);const next=c.loadSalesMinimums();calls[2].resolve({data:[{product_id:'cake',base:4}]});await next;assert.equal(c.salesFor('cake').base,4);
});
test('switching to Midland or signing out discards in-flight recommendations',async()=>{
 const {c,calls}=harness();const a=c.loadSalesMinimums();c.store='midland';await c.loadSalesMinimums();calls[0].resolve({data:[{product_id:'cake',base:99}]});await a;assert.equal(c.salesFor('cake'),null);assert.equal(c.salesMinimums.length,0);
 c.store='finch';const b=c.loadSalesMinimums();c.user=null;calls[1].resolve({data:[{product_id:'cake',base:9}]});await b;assert.equal(c.salesMinimums.length,0);
});

test('all cake stock units are included in mandatory counts while reserved cakes remain excluded',()=>{
 const c=vm.createContext({});
 vm.runInContext(source.match(/const REQUIRED_NAMES=[^\n]+/)[0]+'\n'+source.match(/const REQUIRED_SUBGROUPS=[^\n]+/)[0]+'\n'+source.match(/function requiredItem\(p\)\{[^]*?\n[^\n]+\}/)[0],c);
 for(const subgroup of ['홀케이크','치즈케이크','치즈케이크 · 크림 포함','레어 치즈케이크','요거트 쇼트케이크','티라미수'])assert.equal(c.requiredItem({category:'디저트',subgroup,name_ko:'테스트 케이크'}),true,subgroup);
 assert.equal(c.requiredItem({category:'디저트',subgroup:'홀케이크',name_ko:'예약 케이크'}),false);
});
