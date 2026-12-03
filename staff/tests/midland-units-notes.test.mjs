import test from 'node:test';
import assert from 'node:assert/strict';
import {storeCatalog} from '../store-availability.mjs';
import {midlandBottleBases} from '../store-order-units.mjs';
import {groupedRequestNotes} from '../order-review.mjs';
test('Midland drink bases are 1 kg bottles without changing other stores or shared catalog units',()=>{
 const catalog=[...midlandBottleBases].map(id=>({id,order_unit:'Case',active:true,unit_confirmed:true}));
 assert(storeCatalog(catalog,'midland').every(p=>p.order_unit==='1kg / Bottle'));
 assert(storeCatalog(catalog,'finch').every(p=>p.order_unit==='Case'));
 assert(catalog.every(p=>p.order_unit==='Case'));
});
test('combined history exposes each request memo directly and excludes cancelled notes',()=>{
 const esc=s=>String(s).replaceAll('<','&lt;').replaceAll('>','&gt;');
 const html=groupedRequestNotes([{id:'a',status:'submitted',note:'Earl Grey drink base 1kg'},{id:'b',status:'submitted',note:'<extra>'},{id:'c',status:'cancelled',note:'cancelled memo'}],{t:ko=>ko,esc,orderReference:id=>'KR '+id});
 assert.match(html,/추가 요청 메모/);assert.match(html,/Earl Grey drink base 1kg/);assert.match(html,/KR a/);assert.match(html,/&lt;extra&gt;/);
 assert.doesNotMatch(html,/<details|cancelled memo|<extra>/);
});
