export function addFixedBombItems(manual=[],fixed=[]){
 const rows=new Map(manual.map(i=>[i.product_id,{...i,quantity:Number(i.quantity)}]));
 for(const i of fixed){const old=rows.get(i.product_id);rows.set(i.product_id,{...i,...old,quantity:(old?.quantity||0)+Number(i.quantity)});}
 return [...rows.values()];
}
export function fixedBombMarkup(plan,{t,esc}){
 if(!plan?.pending)return plan?.order_id?`<p class="muted">${t('이 날짜의 고정 크림밤은 이미 발주됐어요. 추가로 담은 품목만 보내요.','Fixed Kream Bombs for this date are already ordered. Only your additional items will be sent.')}</p>`:'';
 const items=plan.items||[],total=items.reduce((n,i)=>n+Number(i.quantity),0);
 return `<details open class="fixed-bomb-plan" style="border:1px solid #e4c7b8;border-radius:12px;padding:10px;margin:10px 0;background:#fff4ec"><summary><strong>${t('요일별 고정 크림밤','Scheduled Kream Bombs')} · ${total}${t('개',' pcs')}</strong></summary><small>${t('아래 고정 수량이 함께 발주됩니다. 직접 담은 크림밤은 이 수량에 추가돼요.','These fixed quantities are included when you submit. Manually added Kream Bombs are extra.')}</small><table style="width:100%;border-collapse:collapse;table-layout:fixed"><tbody>${items.map(i=>`<tr><td style="padding:3px 0;border-bottom:1px solid #eadbd2;overflow-wrap:anywhere">${esc(t(i.name_ko,i.name_en||i.name_ko))}</td><td style="width:54px;text-align:right;border-bottom:1px solid #eadbd2;padding:3px 0">${Number(i.quantity)} ${t('개','pcs')}</td></tr>`).join('')}</tbody></table></details>`;
}
