// Presentation permissions. Actual data access remains enforced by server RLS.
export const previewRoles=[
 ['owner','최종관리자 · 실제 화면','Owner · live workspace'],
 ['employee','매장 직원','Store employee'],
 ['manager','매장 매니저','Store manager'],
 ['general_manager','총괄매니저 · 전 매장','General manager · all stores'],
 ['factory_staff','공장 직원','Factory employee'],
 ['factory_manager','공장 매니저','Factory manager'],
 ['midland_owner','미드랜드 최종관리자','Midland administrator']
];
const shared=['sop','manual'];
const store=['reservations','galleria','galleriaHistory','galleriaSop','manual','receiving','order','history','waste','sop','team','cash','workplaces'];
const factory=['factoryreservations','galleria','galleriaHistory','galleriaSop','factorymanual','production','dispatch','productionlog','finishedstock','inventory','materialreceiving','waste','sop','cash','workplaces','externaldispatch'];
export const combinedRoles=['employee_factory','employee_factory_manager','manager_factory_staff','manager_factory'];
export function visiblePages(role){if(combinedRoles.includes(role)&&role!=='manager_factory'){const storeRole=role==='manager_factory_staff'?'manager':'employee',factoryRole=role==='employee_factory_manager'?'factory_manager':'factory_staff';return [...new Set([...visiblePages(storeRole),...visiblePages(factoryRole)])];}if(role==='owner')return null;if(role==='manager_factory')return [...new Set(['menudisplay','hr',...store,...factory,'costs','daily','cash','accounts','purchases','catalogreview'])];if(role==='employee')return ['menudisplay',...store,'cash'];if(role==='general_manager')return ['menudisplay','hr',...store,'daily','cash','accounts','catalogreview'];if(role==='manager')return ['menudisplay','hr',...store,'daily','cash','accounts','catalogreview'];if(role==='midland_owner')return ['menudisplay',...store.filter(p=>!['team','cash'].includes(p)),'daily','settlement','accounts'];if(role==='factory_staff'||role==='factory')return factory;if(role==='factory_manager')return ['hr',...factory,'costs','purchases','catalogreview'];return [];}
export function canPreview(profile,role){return profile?.active===true&&profile.role==='owner'&&previewRoles.some(r=>r[0]===role)&&role!=='owner';}
export function isFactoryRole(role){return ['factory','factory_staff','factory_manager'].includes(role);}
export function scopePreview(role,storeId,{orders=[],receipts=[],guides=[]}){const factory=isFactoryRole(role);const scopedOrders=orders.filter(o=>factory||o.store_id===storeId),ids=new Set(scopedOrders.map(o=>o.id));return {orders:scopedOrders,receipts:receipts.filter(r=>(factory||r.store_id===storeId)&&ids.has(r.order_id)),guides:guides.filter(g=>{
 if(g.archived)return false;
 if((role==='manager'||role==='general_manager')&&g.store_id===storeId)return true;
 return g.published&&(g.store_id==null||factory||g.store_id===storeId)&&(!g.audience||g.audience==='all'||g.audience===(factory?'factory':'store'));
 })};}

export function orderedPages(pages,role){if(isFactoryRole(role)){const rank=['hr','factorymanual','factoryreservations','production','dispatch','productionlog','finishedstock','inventory','purchases','costs','materialreceiving','waste','sop','cash','workplaces','externaldispatch'];return [...pages].sort((a,b)=>(rank.indexOf(a[0])<0?999:rank.indexOf(a[0]))-(rank.indexOf(b[0])<0?999:rank.indexOf(b[0])));}if(!['employee','manager','general_manager','midland_owner'].includes(role))return pages;const order=['hr','team','manual','receiving','order','history','reservations','waste','daily','sop','cash','settlement'];return [...pages].sort((a,b)=>(order.indexOf(a[0])<0?999:order.indexOf(a[0]))-(order.indexOf(b[0])<0?999:order.indexOf(b[0])));}

export function navigationGroups(pages,role){
 if(combinedRoles.includes(role)){const allowed=visiblePages(role);return navigationGroups(pages,'owner').filter(g=>g.key!=='overview').map(g=>({...g,pages:g.pages.filter(p=>allowed.includes(p[0]))}));}
 if(role!=='owner')return [{key:'role',ko:'',en:'',pages:orderedPages(pages,role).filter(p=>visiblePages(role)?.includes(p[0]))}];
 const groups=[['overview','','',['overview','hr']],['stores','매장 운영','Store operations',['team','manual','receiving','order','history','reservations','waste','daily','sop','cash','settlement']],['factory','공장 운영','Factory operations',['factorymanual','factoryreservations','production','dispatch','productionlog','finishedstock','inventory','purchases','costs','materialreceiving','externaldispatch']],['galleria','갤러리아','Galleria',['galleria','galleriaHistory','galleriaSop']],['menu-displays','메뉴 디스플레이','Menu Display',['menudisplay']],['settings','설정','Settings',['catalogreview','accounts','workplaces']]];
 return groups.map(([key,ko,en,ids])=>({key,ko,en,pages:ids.map(id=>pages.find(p=>p[0]===id)).filter(Boolean)}));
}


