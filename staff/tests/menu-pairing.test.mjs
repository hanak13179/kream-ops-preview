import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizePairCode,validPairCode,formatPairCode,newPairCode,randomSecret,remainingPairSeconds} from '../menu-pairing.mjs';
import {canManageMenu} from '../menu-display-model.mjs';
test('TV code is short, non-ambiguous and accepts only spaces/hyphens as separators',()=>{
 for(let i=0;i<50;i++)assert.equal(validPairCode(newPairCode()),true);
 assert.equal(normalizePairCode(' abcd-2345 '),'ABCD2345');
 assert.equal(formatPairCode('abcd2345'),'ABCD 2345');
 assert.equal(validPairCode('ABCD 2345'),true);
 for(const bad of ['ABC 2345','ABCD1234','ABCDO234','ABCD/2345','ABCD23456'])assert.equal(validPairCode(bad),false);
 assert.match(randomSecret(),/^[a-f0-9]{64}$/);
});
test('pair expiry never becomes negative and the isolated home TV is owner-only',()=>{
 assert.equal(remainingPairSeconds('2026-12-03T12:10:00Z',Date.parse('2026-12-03T12:00:00Z')),600);
 assert.equal(remainingPairSeconds('2026-12-03T12:10:00Z',Date.parse('2026-12-03T12:11:00Z')),0);
 assert.equal(canManageMenu({active:true,role:'owner'},'home-test'),true);
 for(const role of ['manager','general_manager','manager_factory','employee'])assert.equal(canManageMenu({active:true,role,general_manager:true,store_ids:['finch','home-test']},'home-test'),false);
 assert.equal(canManageMenu({active:true,role:'manager_factory_staff',store_ids:['finch']},'finch'),true);
});
