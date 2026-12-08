-- 계정 관리 쉽게: ① 계정 관리자(account_admin) 권한 ② 이메일로 직원 초대 (가입하면 자동으로 들어와요)
-- ① 최종관리자가 정한 사람(account_admin)은 최종관리자처럼 근무지 요청 처리(공장 포함)·권한 바꾸기·접근 막기를 할 수 있어요.
--    단, 최종관리자 계정·자기 자신·총괄매니저/미드랜드 최종관리자 배정은 여전히 최종관리자만 해요.
alter table public.kream_profiles add column if not exists account_admin boolean not null default false;
create or replace function kream_private.is_account_admin() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.kream_profiles p where p.user_id=auth.uid() and p.active and not coalesce(p.access_blocked,false) and (p.role='owner' or p.account_admin))
$$;
revoke all on function kream_private.is_account_admin() from public,anon;
grant execute on function kream_private.is_account_admin() to authenticated;
-- account_admin 칸은 최종관리자만 바꿀 수 있어요 (직원이 자기 프로필을 고쳐서 올릴 수 없게)
create or replace function kream_private.guard_account_admin() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.account_admin is distinct from old.account_admin and coalesce(kream_private.current_role(),'') <> 'owner' and auth.uid() is not null then
  raise exception 'Owner access required' using errcode='42501';
 end if;
 return new;
end$$;
drop trigger if exists kream_guard_account_admin on public.kream_profiles;
create trigger kream_guard_account_admin before update of account_admin on public.kream_profiles for each row execute function kream_private.guard_account_admin();

-- Hana 계정을 계정 관리자로 (최종관리자 Sora 승인으로 적용)
update public.kream_profiles set account_admin=true where user_id=(select id from auth.users where lower(email)='hanak13179@gmail.com');

CREATE OR REPLACE FUNCTION public.kream_list_accounts()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null or (coalesce(kream_private.current_role(),'') not in ('owner','manager') and not kream_private.is_store_factory_manager()) then raise exception 'Owner access required' using errcode='42501';end if;
 return (select coalesce(jsonb_agg(x order by x.created_at desc),'[]'::jsonb) from (
 select u.id as user_id,u.email,coalesce(p.display_name,split_part(u.email,'@',1)) as display_name,
 coalesce(p.role,'employee') as role,coalesce(p.active,false) as active,coalesce(p.general_manager,false) as general_manager,
 coalesce(p.factory_manager,false) as factory_manager,coalesce(p.store_manager,false) as store_manager,coalesce(p.permission_revision,0) as permission_revision,
 coalesce(p.access_blocked,false) as access_blocked,
 coalesce((select jsonb_agg(to_jsonb(r)) from public.kream_access_requests r where r.user_id=u.id and (kream_private.is_account_admin() or (r.location_key<>'factory' and kream_private.can_manage_store(r.location_key)))),'[]'::jsonb) as requests,
 u.created_at,u.email_confirmed_at is not null as email_confirmed,
 coalesce((select jsonb_agg(m.store_id order by m.store_id) from public.kream_memberships m where m.user_id=u.id and (kream_private.is_account_admin() or kream_private.can_manage_store(m.store_id))),'[]'::jsonb) as store_ids,
 (select jsonb_build_object('at',a.changed_at,'by',coalesce(actor.display_name,'Administrator')) from public.kream_access_audit a left join public.kream_profiles actor on actor.user_id=a.changed_by where a.target_user=u.id order by a.changed_at desc limit 1) as last_change
 from auth.users u left join public.kream_profiles p on p.user_id=u.id where u.deleted_at is null and (kream_private.is_account_admin() or (coalesce(p.role,'employee')='employee' and (exists(select 1 from public.kream_memberships m where m.user_id=u.id and kream_private.can_manage_store(m.store_id)) or exists(select 1 from public.kream_access_requests r where r.user_id=u.id and r.location_key<>'factory' and kream_private.can_manage_store(r.location_key)))) or (exists(select 1 from public.kream_profiles me where me.user_id=auth.uid() and me.general_manager) and p.role='manager' and not p.general_manager))
 ) x);
end $function$
;

CREATE OR REPLACE FUNCTION public.kream_assign_access(target_user uuid, access_kind text, store_keys text[], enabled boolean, expected_revision bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare old_profile public.kream_profiles; old_access jsonb; email_name text; selected_stores text[]; new_role text;
begin
 if auth.uid() is null or not kream_private.is_account_admin() then raise exception 'Owner access required' using errcode='42501';end if;
 if kream_private.current_role() is distinct from 'owner' and (access_kind in ('midland_owner','general_manager') or target_user=auth.uid()) then raise exception 'Owner access required' using errcode='42501';end if;
 if access_kind is null or access_kind not in ('employee','manager','employee_factory','employee_factory_manager','manager_factory_staff','manager_factory','general_manager','factory_staff','factory_manager','midland_owner') or enabled is null then raise exception 'Invalid access kind' using errcode='22023';end if;
 select split_part(u.email,'@',1) into email_name from auth.users u where u.id=target_user and u.deleted_at is null for update;
 if not found then raise exception 'Account not found' using errcode='22023';end if;
 select * into old_profile from public.kream_profiles where user_id=target_user for update;
 if old_profile.role='owner' then raise exception 'Owner account is protected' using errcode='42501';end if;
 if expected_revision is null or coalesce(old_profile.permission_revision,0)<>expected_revision then raise exception 'ACCESS_CONFLICT' using errcode='40001';end if;
 old_access=jsonb_build_object('profile',to_jsonb(old_profile),'stores',coalesce((select jsonb_agg(store_id order by store_id) from public.kream_memberships where user_id=target_user),'[]'::jsonb));
 select coalesce(array_agg(distinct k order by k),array[]::text[]) into selected_stores from unnest(coalesce(store_keys,array[]::text[])) k;
 if access_kind='midland_owner' then selected_stores=array['midland'];
 elsif access_kind in ('factory_staff','factory_manager','general_manager') then selected_stores=array[]::text[];end if;
 if exists(select 1 from unnest(selected_stores) k where k is null or not exists(select 1 from public.kream_stores s where s.id=k and s.active)) or (enabled and access_kind in ('employee','manager','employee_factory','employee_factory_manager','manager_factory_staff','manager_factory') and cardinality(selected_stores)=0) then raise exception 'Select active stores' using errcode='22023';end if;
 new_role=case when access_kind='general_manager' then 'manager' when access_kind in ('factory_staff','factory_manager','employee_factory','employee_factory_manager','manager_factory_staff','manager_factory') then 'factory' else access_kind end;
 insert into public.kream_profiles(user_id,display_name,role,active,general_manager,factory_manager,store_manager,permission_revision)
 values(target_user,coalesce(nullif(email_name,''),'Staff'),new_role,enabled,access_kind='general_manager',access_kind in ('factory_manager','employee_factory_manager','manager_factory'),access_kind in ('manager_factory_staff','manager_factory'),1)
 on conflict(user_id) do update set role=excluded.role,active=excluded.active,access_blocked=case when excluded.active then false else kream_profiles.access_blocked end,general_manager=excluded.general_manager,factory_manager=excluded.factory_manager,store_manager=excluded.store_manager,permission_revision=kream_profiles.permission_revision+1;
 delete from public.kream_memberships where user_id=target_user;
 insert into public.kream_memberships(user_id,store_id) select target_user,k from unnest(selected_stores) k;

 -- sync assigned workplace request states, without adding access
 if enabled then
 update public.kream_access_requests r
 set status='approved',reviewed_by=auth.uid(),reviewed_at=clock_timestamp()
 where r.user_id=target_user and r.status='pending'
 and ((r.location_key='factory' and new_role='factory')
 or (r.location_key<>'factory' and (r.location_key=any(selected_stores)
 or (access_kind='general_manager' and exists(select 1 from public.kream_stores s where s.id=r.location_key and s.active)))));
 end if;
 insert into public.kream_access_audit(target_user,changed_by,before_access,after_access)
 values(target_user,auth.uid(),old_access,jsonb_build_object('kind',access_kind,'enabled',enabled,'stores',to_jsonb(selected_stores)));
end $function$
;

CREATE OR REPLACE FUNCTION public.kream_review_workplace(request_key uuid, approve boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.kream_access_requests; p public.kream_profiles; actor_role text=kream_private.current_role();before_json jsonb;
begin
 if auth.uid() is null or (actor_role not in ('owner','manager') and not kream_private.is_store_factory_manager() and not kream_private.is_account_admin()) or actor_role is null then raise exception 'Manager required' using errcode='42501';end if;
 select * into r from public.kream_access_requests where id=request_key for update;
 if not found or r.status<>'pending' or approve is null then raise exception 'Request changed' using errcode='40001';end if;
 select * into p from public.kream_profiles where user_id=r.user_id for update;
 if r.user_id=auth.uid() or p.access_blocked or p.role='owner' then raise exception 'Protected account' using errcode='42501';end if;
 if not kream_private.is_account_admin() and (r.location_key='factory' or p.role<>'employee' or not kream_private.can_manage_store(r.location_key)) then raise exception 'Outside managed stores' using errcode='42501';end if;
 if approve and not exists(select 1 from auth.users where id=r.user_id and email_confirmed_at is not null) then raise exception 'Email verification required' using errcode='22023';end if;
 if approve and r.location_key<>'factory' and not exists(select 1 from public.kream_stores where id=r.location_key and active) then raise exception 'Inactive store' using errcode='22023';end if;
 before_json=to_jsonb(p);
 if approve then
 if r.location_key='factory' then
 if p.role='midland_owner' or p.general_manager then raise exception 'Use owner role editor for this privileged role' using errcode='22023';end if;
 update public.kream_profiles set role='factory',active=true,store_manager=(p.role='manager' or coalesce(p.store_manager,false)),factory_manager=case when p.role='factory' then p.factory_manager else false end,permission_revision=permission_revision+1 where user_id=r.user_id;
 else
 if p.role not in ('employee','manager','midland_owner','factory') or (p.role='midland_owner' and r.location_key<>'midland') then raise exception 'Role does not allow store assignment' using errcode='22023';end if;
 insert into public.kream_memberships(user_id,store_id) values(r.user_id,r.location_key) on conflict do nothing;
 update public.kream_profiles set active=true,permission_revision=permission_revision+1 where user_id=r.user_id;
 end if;end if;
 update public.kream_access_requests set status=case when approve then 'approved' else 'rejected' end,reviewed_by=auth.uid(),reviewed_at=now() where id=r.id;
 insert into public.kream_access_audit(target_user,changed_by,before_access,after_access) values(r.user_id,auth.uid(),before_json,jsonb_build_object('action',case when approve then 'approve_workplace' else 'reject_workplace' end,'location',r.location_key));
end $function$
;

create or replace function public.kream_block_access(target_user uuid,expected_revision bigint) returns void language plpgsql security definer set search_path='' as $$
declare p public.kream_profiles; actor public.kream_profiles; before_json jsonb; affected text[];
begin
 select * into actor from public.kream_profiles where user_id=auth.uid() and active;
 if actor.user_id is null or actor.role not in ('owner','manager') then raise exception 'Manager required' using errcode='42501';end if;
 select * into p from public.kream_profiles where user_id=target_user for update;
 if p.user_id is null or p.role='owner' or p.user_id=auth.uid() or (actor.role<>'owner' and not coalesce(actor.account_admin,false) and (p.role not in ('employee','manager') or p.general_manager or (not actor.general_manager and p.role<>'employee'))) then raise exception 'Protected account' using errcode='42501';end if;
 if expected_revision is null or p.permission_revision<>expected_revision then raise exception 'ACCESS_CONFLICT' using errcode='40001';end if;
 before_json=to_jsonb(p);
 if actor.role='owner' or actor.general_manager or coalesce(actor.account_admin,false) then
 update public.kream_profiles set active=false,access_blocked=true,permission_revision=permission_revision+1 where user_id=target_user;
 update public.kream_access_requests set status='revoked',reviewed_by=auth.uid(),reviewed_at=now() where user_id=target_user and status='pending';
 else
 select coalesce(array_agg(id),array[]::text[]) into affected from public.kream_stores where kream_private.can_manage_store(id);
 if not exists(select 1 from public.kream_memberships where user_id=target_user and store_id=any(affected)) and not exists(select 1 from public.kream_access_requests where user_id=target_user and status='pending' and location_key=any(affected)) then raise exception 'Outside managed stores' using errcode='42501';end if;
 delete from public.kream_memberships where user_id=target_user and store_id=any(affected);
 update public.kream_access_requests set status='revoked',reviewed_by=auth.uid(),reviewed_at=now() where user_id=target_user and location_key=any(affected) and status in ('pending','approved');
 update public.kream_profiles set active=exists(select 1 from public.kream_memberships where user_id=target_user),permission_revision=permission_revision+1 where user_id=target_user;
 end if;
 insert into public.kream_access_audit(target_user,changed_by,before_access,after_access) values(target_user,auth.uid(),before_json,jsonb_build_object('action','block_access','global',actor.role='owner' or actor.general_manager or coalesce(actor.account_admin,false),'stores',to_jsonb(affected)));
end $$;

-- ② 이메일로 초대: 초대해 두면 그 이메일로 가입하고 이메일 인증을 마치는 순간 바로 그 근무지로 들어와요 (승인 기다릴 필요 없음).
--    이미 가입한 사람이면 초대하는 순간 바로 들어와요.
create table if not exists public.kream_access_invites(
 email text primary key check (email = lower(email) and position('@' in email) > 1),
 locations text[] not null,
 invite_kind text not null check (invite_kind in ('employee','manager','factory_staff','employee_factory')),
 invited_by uuid not null references auth.users(id),
 invited_at timestamptz not null default now(),
 used_at timestamptz, used_by uuid references auth.users(id)
);
alter table public.kream_access_invites enable row level security;
revoke all on public.kream_access_invites from public,anon,authenticated;

-- 초대 내용을 계정에 적용 (최종관리자 계정·막힌 계정은 건드리지 않아요)
create or replace function kream_private.apply_access_invite(target uuid,locs text[],kind text,actor uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare p public.kream_profiles; stores text[]; wants_factory boolean; new_role text; before_json jsonb;
begin
 insert into public.kream_profiles(user_id,display_name,role,active) select u.id,left(coalesce(nullif(u.raw_user_meta_data->>'display_name',''),split_part(u.email,'@',1),'Staff'),120),'employee',false from auth.users u where u.id=target on conflict do nothing;
 select * into p from public.kream_profiles where user_id=target for update;
 if p.user_id is null or p.role='owner' or coalesce(p.access_blocked,false) or p.role='midland_owner' or coalesce(p.general_manager,false) then return false; end if;
 select coalesce(array_agg(distinct k),array[]::text[]) into stores from unnest(locs) k where k<>'factory' and exists(select 1 from public.kream_stores s where s.id=k and s.active);
 wants_factory := 'factory'=any(locs) or kind in ('factory_staff','employee_factory');
 before_json := to_jsonb(p);
 insert into public.kream_memberships(user_id,store_id) select target,k from unnest(stores) k on conflict do nothing;
 new_role := case when wants_factory or p.role='factory' then 'factory' when kind='manager' or p.role='manager' then 'manager' else 'employee' end;
 update public.kream_profiles set role=new_role,active=true,
  store_manager=case when new_role='factory' then (coalesce(p.store_manager,false) or kind='manager' or p.role='manager') else false end,
  permission_revision=coalesce(permission_revision,0)+1
 where user_id=target;
 update public.kream_access_requests set status='approved',reviewed_by=actor,reviewed_at=now() where user_id=target and status='pending' and (location_key=any(stores) or (wants_factory and location_key='factory'));
 insert into public.kream_access_audit(target_user,changed_by,before_access,after_access) values(target,actor,before_json,jsonb_build_object('action','invite','locations',to_jsonb(locs),'kind',kind));
 return true;
end$$;
revoke all on function kream_private.apply_access_invite(uuid,text[],text,uuid) from public,anon,authenticated;

-- 초대하기: 계정 관리자는 어디든 (공장 포함, 매니저로도), 매장 매니저는 자기 매장에 직원으로만
create or replace function public.kream_invite_access(target_email text,locations text[],invite_kind text default 'employee') returns text
language plpgsql security definer set search_path='' as $$
declare e text:=lower(trim(target_email)); k text; uid uuid; admin boolean:=kream_private.is_account_admin(); applied boolean;
begin
 if auth.uid() is null or not exists(select 1 from public.kream_profiles where user_id=auth.uid() and active and not coalesce(access_blocked,false)) then raise exception 'Manager required' using errcode='42501'; end if;
 if e is null or e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Bad email' using errcode='22023'; end if;
 if locations is null or cardinality(locations)<1 or cardinality(locations)>6 then raise exception 'Select workplaces' using errcode='22023'; end if;
 if invite_kind not in ('employee','manager','factory_staff','employee_factory') then raise exception 'Bad invite' using errcode='22023'; end if;
 foreach k in array locations loop
  if k='midland' then raise exception 'Midland invites are managed by the Midland administrator' using errcode='42501'; end if;
  if k='factory' then if not admin then raise exception 'Outside managed stores' using errcode='42501'; end if;
  elsif not exists(select 1 from public.kream_stores s where s.id=k and s.active) then raise exception 'Invalid workplace' using errcode='22023';
  elsif not admin and not kream_private.can_manage_store(k) then raise exception 'Outside managed stores' using errcode='42501'; end if;
 end loop;
 if not admin and invite_kind<>'employee' then raise exception 'Outside managed stores' using errcode='42501'; end if;
 if ('factory'=any(locations)) and invite_kind not in ('factory_staff','employee_factory') then invite_kind := case when cardinality(locations)>1 then 'employee_factory' else 'factory_staff' end; end if;
 select id into uid from auth.users where lower(email)=e and deleted_at is null;
 if uid=auth.uid() then raise exception 'Protected account' using errcode='42501'; end if;
 if uid is not null and exists(select 1 from auth.users where id=uid and email_confirmed_at is not null) then
  if not admin and exists(select 1 from public.kream_profiles where user_id=uid and role<>'employee') then raise exception 'Protected account' using errcode='42501'; end if;
  applied := kream_private.apply_access_invite(uid,locations,invite_kind,auth.uid());
  if not applied then raise exception 'Protected account' using errcode='42501'; end if;
  delete from public.kream_access_invites where email=e;
  return 'applied';
 end if;
 insert into public.kream_access_invites(email,locations,invite_kind,invited_by) values(e,locations,invite_kind,auth.uid())
 on conflict(email) do update set locations=excluded.locations,invite_kind=excluded.invite_kind,invited_by=excluded.invited_by,invited_at=now(),used_at=null,used_by=null;
 return 'invited';
end$$;
revoke all on function public.kream_invite_access(text,text[],text) from public,anon;
grant execute on function public.kream_invite_access(text,text[],text) to authenticated;

create or replace function public.kream_list_invites() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('email',i.email,'locations',i.locations,'kind',i.invite_kind,'invited_at',i.invited_at,'by',coalesce(p.display_name,'')) order by i.invited_at desc),'[]'::jsonb)
 from public.kream_access_invites i left join public.kream_profiles p on p.user_id=i.invited_by
 where i.used_at is null and auth.uid() is not null and (kream_private.is_account_admin() or (not ('factory'=any(i.locations)) and not exists(select 1 from unnest(i.locations) k where not kream_private.can_manage_store(k))))
$$;
revoke all on function public.kream_list_invites() from public,anon;
grant execute on function public.kream_list_invites() to authenticated;

create or replace function public.kream_cancel_invite(target_email text) returns void language plpgsql security definer set search_path='' as $$
declare i public.kream_access_invites;
begin
 select * into i from public.kream_access_invites where email=lower(trim(target_email));
 if not found then return; end if;
 if not kream_private.is_account_admin() and (i.invited_by<>auth.uid() and exists(select 1 from unnest(i.locations) k where k='factory' or not kream_private.can_manage_store(k))) then raise exception 'Outside managed stores' using errcode='42501'; end if;
 delete from public.kream_access_invites where email=i.email;
end$$;
revoke all on function public.kream_cancel_invite(text) from public,anon;
grant execute on function public.kream_cancel_invite(text) to authenticated;

-- 초대받은 이메일로 가입해서 이메일 인증이 끝나면 바로 적용
create or replace function kream_private.use_access_invite() returns trigger language plpgsql security definer set search_path='' as $$
declare i public.kream_access_invites;
begin
 if new.email_confirmed_at is null or (tg_op='UPDATE' and old.email_confirmed_at is not null) then return new; end if;
 select * into i from public.kream_access_invites where email=lower(new.email) and used_at is null;
 if not found then return new; end if;
 if kream_private.apply_access_invite(new.id,i.locations,i.invite_kind,i.invited_by) then
  update public.kream_access_invites set used_at=now(),used_by=new.id where email=i.email;
 end if;
 return new;
end$$;
revoke all on function kream_private.use_access_invite() from public,anon,authenticated;
-- 이름 순서: kream_signup_requests(프로필 만들기) 다음에 돌아요
drop trigger if exists kream_signup_zz_invite on auth.users;
create trigger kream_signup_zz_invite after insert or update of email_confirmed_at on auth.users for each row execute function kream_private.use_access_invite();
