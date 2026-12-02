-- 선호 매장: 직원이 가능 시간 화면에서 고르고, 자동 스케줄이 그 매장 근무를 먼저 줘요.
alter table public.kream_team_prefs add column if not exists preferred_store text check (preferred_store is null or preferred_store in ('downtown','richmond-hill','finch'));
create or replace function public.kream_team_save_availability(rows jsonb,new_max_hours numeric,new_note text,new_desired_hours numeric,new_want_max boolean,new_preferred_store text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not kream_private.team_active() then raise exception 'Authentication required' using errcode='42501'; end if;
 if auth.uid() is null or not exists(select 1 from public.kream_profiles where user_id=auth.uid() and active) then raise exception 'Authentication required' using errcode='42501'; end if;
 if rows is null or jsonb_typeof(rows)<>'array' or jsonb_array_length(rows)>7 then raise exception 'Bad availability' using errcode='22023'; end if;
 -- 선호 매장은 내가 속한 1·3·4호점 중에서만
 if new_preferred_store is not null and not exists(select 1 from public.kream_memberships m where m.user_id=auth.uid() and m.store_id=new_preferred_store and kream_private.is_team_store(new_preferred_store)) then raise exception 'Bad preferred store' using errcode='22023'; end if;
 delete from public.kream_team_availability where user_id=auth.uid();
 insert into public.kream_team_availability(user_id,weekday,kind,start_min,end_min)
 select auth.uid(),(r->>'weekday')::smallint,r->>'kind',(r->>'start_min')::int,(r->>'end_min')::int from jsonb_array_elements(rows) r;
 insert into public.kream_team_prefs(user_id,max_hours,desired_hours,want_max,note,preferred_store,updated_at) values(auth.uid(),new_max_hours,new_desired_hours,coalesce(new_want_max,false),coalesce(new_note,''),new_preferred_store,now())
 on conflict(user_id) do update set max_hours=excluded.max_hours,desired_hours=excluded.desired_hours,want_max=excluded.want_max,note=excluded.note,preferred_store=excluded.preferred_store,updated_at=now();
end $$;
revoke all on function public.kream_team_save_availability(jsonb,numeric,text,numeric,boolean,text) from public,anon;
grant execute on function public.kream_team_save_availability(jsonb,numeric,text,numeric,boolean,text) to authenticated;

-- Existing cached clients keep the preferred store when saving the previous five-argument form.
create or replace function public.kream_team_save_availability(rows jsonb,new_max_hours numeric,new_note text,new_desired_hours numeric default null,new_want_max boolean default false) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform public.kream_team_save_availability(rows,new_max_hours,new_note,new_desired_hours,new_want_max,(select preferred_store from public.kream_team_prefs where user_id=auth.uid()));
end $$;
revoke all on function public.kream_team_save_availability(jsonb,numeric,text,numeric,boolean) from public,anon;
grant execute on function public.kream_team_save_availability(jsonb,numeric,text,numeric,boolean) to authenticated;
