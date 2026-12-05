-- Menu Display only: keep ordering, cash and all other permissions unchanged.
create or replace function kream_private.menu_store(s text)
returns boolean language sql stable security definer set search_path='' as $$
 select case
  when s is null then kream_private.menu_owner()
  when not(s=any(array['downtown','midland','richmond-hill','finch'])) then false
  when kream_private.menu_owner() then true
  else kream_private.can_order_store(s) and (
   s<>'midland' or exists(select 1 from public.kream_profiles p
    where p.user_id=auth.uid() and p.role='midland_owner' and p.active and not coalesce(p.access_blocked,false))
  ) end;
$$;
