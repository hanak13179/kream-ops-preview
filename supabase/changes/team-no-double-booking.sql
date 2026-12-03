-- Race-safe, deferred overlap prevention, including simultaneous manager edits.
-- The exclusion constraint checks the final transaction state, so swaps work.
create extension if not exists btree_gist with schema extensions;
drop trigger if exists team_no_double_booking on public.kream_team_shifts;
do $$begin
 if not exists(select 1 from pg_constraint where conrelid='public.kream_team_shifts'::regclass and conname='team_no_double_booking') then
  alter table public.kream_team_shifts add constraint team_no_double_booking
   exclude using gist(user_id extensions.gist_uuid_ops with =, shift_date extensions.gist_date_ops with =, int4range(start_min,end_min,'[)') with &&)
   where(user_id is not null) deferrable initially deferred;
 end if;
end$$;

-- 매니저는 1·3·4호점 스케줄을 다 볼 수 있어요 (고치기·게시는 여전히 자기 매장만).
-- 그래야 한 사람을 두 매장에 넣을 때 겹침·1시간 간격을 매니저 화면에서 바로 확인해요.
create or replace function kream_private.team_any_manager() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from unnest(array['downtown','richmond-hill','finch']) s where kream_private.team_manager(s))
$$;
revoke all on function kream_private.team_any_manager() from public,anon;
grant execute on function kream_private.team_any_manager() to authenticated;
drop policy if exists team_shifts_read on public.kream_team_shifts;
create policy team_shifts_read on public.kream_team_shifts for select to authenticated using(kream_private.team_active() and (
 kream_private.team_manager(store_id) or user_id=auth.uid() or (published and kream_private.team_member(store_id))
 or (kream_private.is_team_store(store_id) and kream_private.team_any_manager())));

-- Managers need display names for the cross-store shifts they can now view.
-- This returns only ID, display name and role; contact and payroll data stay private.
create or replace function public.kream_team_people(target_store text)
returns table(user_id uuid,display_name text,role text)
language sql stable security definer set search_path='' as $$
 select p.user_id,p.display_name,p.role from public.kream_profiles p
 where kream_private.team_active() and kream_private.is_team_store(target_store)
 and (kream_private.team_member(target_store) or kream_private.team_any_manager())
 and p.active and not coalesce(p.access_blocked,false)
 and (exists(select 1 from public.kream_memberships m where m.user_id=p.user_id and m.store_id=target_store)
  or exists(select 1 from public.kream_team_shifts s where s.user_id=p.user_id and s.store_id=target_store and s.shift_date>=current_date-62))
 order by p.display_name
$$;
revoke all on function public.kream_team_people(text) from public,anon;
grant execute on function public.kream_team_people(text) to authenticated;
