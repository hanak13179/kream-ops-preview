// Confirmed missing quantities close the receiving task, not the physical shortage.
// Never add a missing quantity to stock or change dispatch-based billing.
export function receiptConfirmationCovers(order,rows,reviews=[],dispatches=[]){
 // Completed orders include audited historical closures without a new stock receipt.
 if(order.status==='received')return true;
 const pending=rows.filter(p=>p.receivable>0);if(!pending.length)return true;
 const latestDispatch=Math.max(Date.parse(order.dispatch_finalized_at)||0,...dispatches.filter(d=>d.order_id===order.id).map(d=>Date.parse(d.created_at)||0));
 return reviews.some(review=>{
  if(review.order_id!==order.id||(Date.parse(review.created_at)||0)<latestDispatch)return false;
  const expected=new Map((review.expected_items||[]).map(p=>[p.product_id,Number(p.quantity)]));
  const actual=new Map((review.actual_items||[]).map(p=>[p.product_id,p.quantity]));
  return pending.every(p=>expected.get(p.product_id)>=p.receivable&&actual.has(p.product_id)&&actual.get(p.product_id)!=null&&Number.isFinite(Number(actual.get(p.product_id)))&&Number(actual.get(p.product_id))>=0);
 });
}

// Zero-only confirmations have no stock receipt rows, but must remain visible in history.
export function receivingHistory(receipts=[],reviews=[]){
 const byId=new Map(reviews.map(r=>[r.id,r])),seen=new Set();
 const history=receipts.map(r=>{seen.add(r.id);const review=byId.get(r.id);return review?{...r,kream_receipt_items:review.actual_items}:r;});
 for(const r of reviews)if(!seen.has(r.id)){seen.add(r.id);history.push({id:r.id,order_id:r.order_id,store_id:r.store_id,note:r.note,recorded_name:r.recorded_name,created_at:r.created_at,kream_receipt_items:r.actual_items||[]});}
 return history.sort((a,b)=>(b.created_at||'').localeCompare(a.created_at||'')||String(a.id).localeCompare(String(b.id)));
}
