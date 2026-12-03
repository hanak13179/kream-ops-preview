import test from 'node:test';
import assert from 'node:assert/strict';
import {outstanding} from '../operations.mjs';
import {receiptConfirmationCovers,receivingHistory} from '../receiving-completion.mjs';
const order={id:'order',dispatch_finalized_at:'2026-11-24T14:45:00Z',kream_order_items:[{product_id:'gloves',quantity:1}]};
const dispatched=[{order_id:'order',created_at:'2026-11-24T14:45:00Z',kream_dispatch_items:[{product_id:'gloves',quantity:1}]}];
const review={id:'confirmation',order_id:'order',store_id:'finch',created_at:'2026-11-30T17:02:00Z',expected_items:[{product_id:'gloves',quantity:1}],actual_items:[{product_id:'gloves',quantity:0}]};
test('confirmed missing zero leaves the waiting list but does not become received stock',()=>{
 const rows=outstanding(order,[],dispatched,[review]);assert.equal(rows[0].receiptConfirmed,true);assert.equal(rows[0].received,0);assert.equal(rows[0].receivable,1);assert.equal(rows[0].remaining,1);
 assert.equal(rows.some(p=>p.receivable>0&&!p.receiptConfirmed),false);
});
test('confirmation must cover every outstanding item and the current dispatch',()=>{
 assert.equal(receiptConfirmationCovers(order,[{product_id:'gloves',receivable:1},{product_id:'other',receivable:1}],[review],dispatched),false);
 assert.equal(receiptConfirmationCovers({...order,id:'different'},[{product_id:'gloves',receivable:1}],[review],dispatched),false);
 assert.equal(receiptConfirmationCovers(order,[{product_id:'gloves',receivable:2}],[review],dispatched),false);
 assert.equal(receiptConfirmationCovers(order,[{product_id:'gloves',receivable:1}],[review],[{...dispatched[0],created_at:'2026-12-01T10:00:00Z'}]),false);
});
test('zero-only confirmations persist in history and paired receipts are not duplicated',()=>{
 const physical={id:'confirmation',order_id:'order',created_at:review.created_at,kream_receipt_items:[]};
 assert.equal(receivingHistory([],[review]).length,1);assert.equal(receivingHistory([],[review])[0].kream_receipt_items[0].quantity,0);
 assert.equal(receivingHistory([physical],[review]).length,1);assert.deepEqual(physical.kream_receipt_items,[]);
});

test('audited historical closure ends the task without manufacturing receipt quantities',()=>{
 const closed={...order,status:'received'};
 const rows=outstanding(closed,[],dispatched,[]);
 assert.equal(rows[0].receiptConfirmed,true);
 assert.equal(rows[0].received,0);
 assert.equal(rows[0].remaining,1);
 assert.equal(receiptConfirmationCovers({...order,status:'dispatched'},rows,[],dispatched),false);
 const audit={...review,id:'admin',actual_items:[],expected_items:[],note:'Historical administrative closure'};
 assert.equal(receivingHistory([],[audit])[0].note,audit.note);
 assert.deepEqual(receivingHistory([],[audit])[0].kream_receipt_items,[]);
});
