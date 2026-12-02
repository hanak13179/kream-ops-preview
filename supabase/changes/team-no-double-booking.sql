-- 한 사람이 같은 시간에 두 근무 (1·3·4호점·4호점 키친 어디든) 못 들어가게 서버에서도 막아요.
-- 맞바꾸기처럼 한 번에 여러 근무를 바꿀 때를 위해 저장이 끝날 때(커밋 시점) 확인해요.
create or replace function kream_private.team_no_double_booking() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.user_id is null then return null; end if;
 if exists(select 1 from public.kream_team_shifts s where s.user_id=new.user_id and s.id<>new.id and s.shift_date=new.shift_date
   and s.start_min<new.end_min and new.start_min<s.end_min) then
  raise exception 'Double booked: this person already has a shift at that time' using errcode='23P01';
 end if;
 return null;
end$$;
drop trigger if exists team_no_double_booking on public.kream_team_shifts;
create constraint trigger team_no_double_booking after insert or update of user_id,shift_date,start_min,end_min on public.kream_team_shifts
 deferrable initially deferred for each row execute function kream_private.team_no_double_booking();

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
