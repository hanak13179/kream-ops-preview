// Midland receives these house-made drink bases by one 1 kg bottle.
export const midlandBottleBases=new Set(['matcha','sheet-0a6b73a380','sheet-89a1767698','sheet-3202c56fb4','sheet-aaa7b432fb','sheet-4a235a08fc','midland-sheet-taro-base-1kg','midland-sheet-tiramisu-latte-base']);
export function storeOrderUnit(product,store){return store==='midland'&&midlandBottleBases.has(product?.id??product?.product_id)?'1kg / Bottle':product?.order_unit||'';}
