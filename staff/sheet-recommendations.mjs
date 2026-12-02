// Sheet values are fallbacks only. Manager rules and actual stock remain authoritative.
// 순서: 매니저가 정한 최소수량(요일 규칙 → 최소수량 칸) > 판매량 자동 최소수량 > 재고 시트 추천
export function withSheetRule(rule,entry,count,sales){
 const auto=sales?.base!=null&&Number.isFinite(Number(sales.base))?{...rule,weekday_base:Number(sales.base),weekend_base:null,weekend_days:rule?.weekend_days||[5,6,0],sales_auto:true,sales_avg:sales.daily_avg}:null;
 if(rule?.weekday_base!=null||rule?.weekend_base!=null)return rule;
 if(!entry||entry.match_status==='availability')return count?.minimum==null&&auto?auto:rule;
 if(count?.minimum!=null)return {...rule,weekday_base:Number(count.minimum),weekend_base:null,weekend_days:rule?.weekend_days||[5,6,0]};
 if(auto)return auto;
 if(!entry||entry.match_status!=='ready'||entry.order_quantity==null)return rule;
 return {...rule,weekday_base:Number(entry.order_quantity),weekend_base:null,weekend_days:rule?.weekend_days||[5,6,0],sheet_fallback:true};
}
export function sheetRecommendationLabel(entry,t){
 if(!entry)return '';
 if(entry.match_status==='availability')return t('있음/없음 확인 대상 · 용량 환산 제외','Availability check · no quantity conversion');
 const sourceUnit=entry.package_unit==='소포장 판매분'?t('소포장 판매분','retail packs'):entry.package_unit==='판매분'?t('판매분','servings'):String(entry.source_name||'').includes('세트')?t('세트','sets'):entry.source_unit;
 return t('시트 추천','Sheet suggestion')+': '+entry.source_quantity+' '+sourceUnit+(entry.match_status==='unit_pending'?t(' · 발주단위 환산 필요',' · order-unit conversion pending'):'');
}
