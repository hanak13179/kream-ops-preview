-- Separate TV enrollment from menu editing. Existing menu RLS stays manager-only.
create or replace function kream_private.menu_store(s text)
returns boolean language sql stable security definer set search_path='' as $$
 select case when s is null then kream_private.menu_owner()
 when not(s=any(array['downtown','midland','richmond-hill','finch'])) then false
 when kream_private.menu_owner() then true
 else kream_private.can_manage_store(s) and (s<>'midland' or exists(
  select 1 from public.kream_profiles p where p.user_id=auth.uid() and p.role='midland_owner'
  and p.active and not coalesce(p.access_blocked,false))) end;
$$;
create or replace function kream_private.menu_connection_store(s text)
returns boolean language sql stable security definer set search_path='' as $$
 select case when s is null then kream_private.menu_owner()
 else s=any(array['downtown','midland','richmond-hill','finch']) and kream_private.can_order_store(s) end;
$$;
revoke all on function kream_private.menu_connection_store(text) from public,anon;
grant execute on function kream_private.menu_connection_store(text) to authenticated;
create or replace function public.kream_menu_connection_snapshot()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from unnest(array['downtown','midland','richmond-hill','finch']) s where kream_private.menu_connection_store(s)) then
  raise exception 'MENU_ACCESS_DENIED' using errcode='42501';
 end if;
 return (select jsonb_build_object('revision',coalesce(sum(d.revision),0),'displays',coalesce(jsonb_agg(
  jsonb_build_object('id',d.id,'store_id',d.store_id,'alias',d.alias,'revision',d.revision,
   'paired',exists(select 1 from kream_private.menu_devices k where k.display_id=d.id)) order by d.id),'[]'::jsonb))
  from public.kream_menu_displays d where not d.archived and kream_private.menu_connection_store(d.store_id));
end$$;
revoke all on function public.kream_menu_connection_snapshot() from public,anon;
grant execute on function public.kream_menu_connection_snapshot() to authenticated;
create or replace function public.kream_menu_claim_code(pair_code text,display_key text,expected_revision bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare p kream_private.menu_pair_sessions%rowtype;d public.kream_menu_displays%rowtype;c text:=upper(regexp_replace(coalesce(pair_code,''),'[[:space:]-]','','g'));
begin
 if auth.uid() is null or not exists(select 1 from unnest(array['downtown','midland','richmond-hill','finch']) s where kream_private.menu_connection_store(s)) then raise exception 'MENU_ACCESS_DENIED' using errcode='42501';end if;
 if not kream_private.menu_pair_limit('claim:'||auth.uid()::text,10,60) then return jsonb_build_object('error','PAIR_RATE_LIMIT');end if;
 if c!~'^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$' then return jsonb_build_object('error','PAIR_CODE_INVALID');end if;
 -- Always lock the display first, matching all other device mutation lock order.
 select * into d from public.kream_menu_displays where id=display_key and not archived for update;
 if not found or not kream_private.menu_connection_store(d.store_id) then raise exception 'MENU_ACCESS_DENIED' using errcode='42501';end if;
 select * into p from kream_private.menu_pair_sessions where code=c for update;
 if not found or p.expires_at<=clock_timestamp() then return jsonb_build_object('error','PAIR_CODE_EXPIRED');end if;
 if p.display_id is not null then
  if p.display_id=d.id and p.claimed_by=auth.uid() and exists(select 1 from kream_private.menu_devices where display_id=d.id and key_hash=p.secret_hash) then return jsonb_build_object('status','paired','displayId',d.id);end if;
  return jsonb_build_object('error','PAIR_CODE_USED');
 end if;
 if expected_revision is null or d.revision<>expected_revision then return jsonb_build_object('error','MENU_CHANGED');end if;
 insert into kream_private.menu_devices(display_id,key_hash,issued_by) values(d.id,p.secret_hash,auth.uid()) on conflict(display_id) do update set key_hash=excluded.key_hash,issued_by=excluded.issued_by,issued_at=now();
 update kream_private.menu_pair_sessions set display_id=d.id,claimed_by=auth.uid(),claimed_at=now() where id=p.id;
 update public.kream_menu_displays set last_seen=null,last_applied=null,revision=revision+1 where id=d.id;
 return jsonb_build_object('status','paired','displayId',d.id);
end$$;
revoke all on function public.kream_menu_claim_code(text,text,bigint) from public,anon;
grant execute on function public.kream_menu_claim_code(text,text,bigint) to authenticated;
