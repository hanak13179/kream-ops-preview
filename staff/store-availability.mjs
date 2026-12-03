import {storeOrderUnit} from './store-order-units.mjs?v=20261203-midland-units';
// Ordering visibility only. Keep the full catalog for production and history.
export function availableForStore(product, store) {
  if(product.id==='cash-envelope'&&store==='midland')return false;
  if(product.id?.startsWith('midland-sheet-')&&store!=='midland'&&!['midland-sheet-tiramisu-matcha','midland-sheet-yogurt-blueberry','midland-sheet-yogurt-green-grape'].includes(product.id))return false;
  if(product.id==='pantry-cookie-set'&&store!=='finch')return false;
  if(product.category==='키친 발주'&&store!=='finch')return false;
  const creamBomb = product.id?.startsWith('bomb-') || product.subgroup === '크림밤' || /크림밤/.test(product.name_ko || '');
  return !creamBomb || store === 'midland';
}
export function storeCatalog(catalog, store) {
  return catalog.filter(product => availableForStore(product, store)).map(product=>({...product,order_unit:storeOrderUnit(product,store)}));
}
