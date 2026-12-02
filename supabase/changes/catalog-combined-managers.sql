-- 공장 겸 매장 매니저(role='factory' + store_manager)도 매니저처럼 발주 품목을 추가·수정할 수 있게 해요.
-- (앱은 이 계정을 매니저로 보고 '+ 발주 품목 추가'를 보여주는데, 서버가 'Product management denied'로 막고 있었어요.)
create or replace function kream_private.catalog_manager() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.kream_profiles p where p.user_id=auth.uid() and p.active and not coalesce(p.access_blocked,false)
  and (p.role in ('owner','manager') or (p.role='factory' and coalesce(p.store_manager,false))))
$$;
revoke all on function kream_private.catalog_manager() from public,anon;
grant execute on function kream_private.catalog_manager() to authenticated;

create or replace function public.kream_save_product(product_key text,korean_name text,english_name text,main_category text,sub_category text,unit_label text,unit_verified boolean,is_active boolean,is_archived boolean,image_path text,team_key text,expected_revision bigint) returns text language plpgsql security definer set search_path='' as $$
declare old public.kream_catalog%rowtype;saved public.kream_catalog%rowtype;author text;
begin
 if auth.uid() is null or not kream_private.catalog_manager() then raise exception 'Product management denied' using errcode='42501';end if;
 if product_key is null or char_length(product_key) not between 1 and 100 or korean_name is null or char_length(btrim(korean_name)) not between 1 and 160 or english_name is null or char_length(btrim(english_name)) not between 1 and 160 or main_category is null or char_length(main_category)>80 or sub_category is null or char_length(sub_category)>80 or unit_label is null or char_length(btrim(unit_label)) not between 1 and 80 or unit_verified is null or is_active is null or is_archived is null or is_active and is_archived or (team_key is not null and team_key not in ('breads','desserts','cookies','other')) then raise exception 'Invalid product' using errcode='22023';end if;
 if image_path is not null and (char_length(image_path)>250 or not exists(select 1 from storage.objects o where o.bucket_id='kream-product-photos' and o.name=image_path)) then raise exception 'Invalid product photo' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('kream-product:'||product_key,0));
 select * into old from public.kream_catalog where id=product_key for update;
 if coalesce(old.revision,0) is distinct from expected_revision then raise exception 'PRODUCT_CONFLICT' using errcode='40001';end if;
 if old.id is not null and old.order_unit<>btrim(unit_label) and (exists(select 1 from public.kream_order_items where product_id=product_key) or exists(select 1 from public.kream_stock where product_id=product_key) or exists(select 1 from public.kream_production_logs where product_id=product_key)) then raise exception 'UNIT_IN_USE' using errcode='22023';end if;
 insert into public.kream_catalog(id,name_ko,name_en,category,subgroup,order_unit,unit_confirmed,active,archived,photo_path,production_team)
 values(product_key,btrim(korean_name),btrim(english_name),btrim(main_category),btrim(sub_category),btrim(unit_label),unit_verified,is_active,is_archived,image_path,team_key)
 on conflict(id) do update set name_ko=excluded.name_ko,name_en=excluded.name_en,category=excluded.category,subgroup=excluded.subgroup,order_unit=excluded.order_unit,unit_confirmed=excluded.unit_confirmed,active=excluded.active,archived=excluded.archived,photo_path=excluded.photo_path,production_team=excluded.production_team
 returning * into saved;
 select display_name into author from public.kream_profiles where user_id=auth.uid();
 insert into public.kream_catalog_audit(product_id,previous_data,new_data,recorded_by,recorded_name) values(product_key,case when old.id is null then null else to_jsonb(old) end,to_jsonb(saved),auth.uid(),author);
 return product_key;
end;$$;
revoke all on function public.kream_save_product(text,text,text,text,text,text,boolean,boolean,boolean,text,text,bigint) from public,anon;
grant execute on function public.kream_save_product(text,text,text,text,text,text,boolean,boolean,boolean,text,text,bigint) to authenticated;

drop policy if exists kream_photo_upload on storage.objects;
create policy kream_photo_upload on storage.objects for insert to authenticated with check(bucket_id='kream-product-photos' and kream_private.catalog_manager() and (storage.foldername(name))[1]=auth.uid()::text);
