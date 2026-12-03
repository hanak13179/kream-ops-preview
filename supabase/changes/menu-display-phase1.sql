-- Menu Display and short-code pairing, reviewed 2026-12-03.
-- Additive schema; never modifies ordering, reservations, stock or cash tables.
begin;
create or replace function kream_private.menu_owner() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.kream_profiles where user_id=auth.uid() and active and not access_blocked and role='owner');
$$;
create or replace function kream_private.menu_store(s text) returns boolean language sql stable security definer set search_path='' as $$
 select case when s is null then kream_private.menu_owner() else s=any(array['downtown','midland','richmond-hill','finch']) and kream_private.can_manage_store(s) end;
$$;
create or replace function kream_private.menu_any() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from unnest(array['downtown','midland','richmond-hill','finch']) s where kream_private.menu_store(s));
$$;
create or replace function kream_private.menu_folder(f text,writing boolean default false) returns boolean language sql stable security definer set search_path='' as $$
 select case when f=any(array['common','seasonal','promotions']) then case when writing then kream_private.menu_owner() else kream_private.menu_any() end else kream_private.menu_store(f) end;
$$;
revoke all on function kream_private.menu_owner(),kream_private.menu_store(text),kream_private.menu_any(),kream_private.menu_folder(text,boolean) from public,anon;
grant execute on function kream_private.menu_owner(),kream_private.menu_store(text),kream_private.menu_any(),kream_private.menu_folder(text,boolean) to authenticated;

create table public.kream_menu_media(
 id uuid primary key default gen_random_uuid(),folder text not null check(folder in('common','downtown','midland','richmond-hill','finch','seasonal','promotions')),
 object_path text not null unique,title text not null check(length(title) between 1 and 150),kind text not null check(kind in('image','video')),
 mime text not null check(mime in('image/jpeg','image/png','image/webp','video/mp4','video/webm')),
 width integer not null check(width between 1 and 16384),height integer not null check(height between 1 and 16384),duration numeric,
 bytes bigint not null check(bytes between 1 and 52428800),hash text not null check(hash~'^[a-f0-9]{64}$'),archived boolean not null default false,
 created_by uuid not null references public.kream_profiles(user_id),created_at timestamptz not null default now()
);
create table public.kream_menu_playlists(
 id uuid primary key default gen_random_uuid(),store_id text references public.kream_stores(id),title text not null check(length(title) between 1 and 100),
 items jsonb not null check(jsonb_typeof(items)='array' and jsonb_array_length(items) between 1 and 100),revision bigint not null default 1,
 created_by uuid not null references public.kream_profiles(user_id),updated_at timestamptz not null default now(),
 check(store_id is null or store_id in('downtown','midland','richmond-hill','finch'))
);
create table public.kream_menu_displays(
 id text primary key check(id~'^[DMRPT][0-9]{2,4}$'),store_id text references public.kream_stores(id),alias text not null check(length(alias) between 1 and 100),
 inches integer check(inches between 10 and 150),size_note text,
 orientation text not null default 'landscape' check(orientation in('landscape','portrait')),
 ratio text not null default '16:9' check(ratio in('16:9','9:16','4:3')),fit text not null default 'contain' check(fit in('contain','cover')),
 draft_playlist_id uuid references public.kream_menu_playlists(id),published_id uuid,revision bigint not null default 1,archived boolean not null default false,
 last_seen timestamptz,last_applied uuid,created_at timestamptz not null default now(),
 check((store_id is null and id~'^T[0-9]{2,4}$') or (store_id is not null and store_id in('downtown','midland','richmond-hill','finch') and id!~'^T'))
);
create table public.kream_menu_schedules(
 id uuid primary key default gen_random_uuid(),targets text[] not null check(cardinality(targets) between 1 and 100),manifests jsonb not null,
 starts_at timestamptz not null,status text not null default 'scheduled' check(status in('scheduled','published','cancelled','failed')),
 created_by uuid not null references public.kream_profiles(user_id),created_at timestamptz not null default now(),finished_at timestamptz,error text
);
create table public.kream_menu_publications(
 id uuid primary key default gen_random_uuid(),display_id text not null references public.kream_menu_displays(id),version bigint not null,
 manifest jsonb not null,actor_id uuid not null references public.kream_profiles(user_id),created_at timestamptz not null default now(),
 restored_from uuid references public.kream_menu_publications(id),schedule_id uuid references public.kream_menu_schedules(id),
 unique(display_id,version),unique(schedule_id,display_id)
);
alter table public.kream_menu_displays add foreign key(published_id) references public.kream_menu_publications(id);
create table kream_private.menu_devices(display_id text primary key references public.kream_menu_displays(id),key_hash text not null,issued_by uuid not null references public.kream_profiles(user_id),issued_at timestamptz not null default now());
create table kream_private.menu_schedule_slots(display_id text not null references public.kream_menu_displays(id),starts_at timestamptz not null,schedule_id uuid not null references public.kream_menu_schedules(id),primary key(display_id,starts_at));
alter table kream_private.menu_devices enable row level security;
alter table kream_private.menu_schedule_slots enable row level security;
revoke all on kream_private.menu_devices,kream_private.menu_schedule_slots from public,anon,authenticated;
create index kream_menu_displays_store_idx on public.kream_menu_displays(store_id,archived);
create index kream_menu_media_folder_idx on public.kream_menu_media(folder,archived);
create index kream_menu_publications_display_idx on public.kream_menu_publications(display_id,created_at desc);
create index kream_menu_schedule_due_idx on public.kream_menu_schedules(starts_at) where status='scheduled';
do $$ declare tab text;begin
 foreach tab in array array['kream_menu_media','kream_menu_playlists','kream_menu_displays','kream_menu_schedules','kream_menu_publications'] loop
  execute format('alter table public.%I enable row level security',tab);
  execute format('revoke all on public.%I from public,anon,authenticated',tab);
  execute format('grant select on public.%I to authenticated',tab);
 end loop;
end $$;
create policy menu_displays_read on public.kream_menu_displays for select to authenticated using(kream_private.menu_store(store_id));
create policy menu_media_read on public.kream_menu_media for select to authenticated using(kream_private.menu_folder(folder));
create policy menu_playlists_read on public.kream_menu_playlists for select to authenticated using(case when store_id is null then kream_private.menu_any() else kream_private.menu_store(store_id) end);
create policy menu_publications_read on public.kream_menu_publications for select to authenticated using(exists(select 1 from public.kream_menu_displays d where d.id=display_id and kream_private.menu_store(d.store_id)));
-- Cross-store schedules contain manifests for all targets; only fully authorized
-- readers get direct rows. The admin snapshot safely redacts partially scoped jobs.
create policy menu_schedules_read on public.kream_menu_schedules for select to authenticated using(targets <@ array(select d.id from public.kream_menu_displays d where kream_private.menu_store(d.store_id)));

-- Fixed device IDs and store assignments cannot be reassigned by any edit RPC.
create or replace function kream_private.menu_display_identity() returns trigger language plpgsql set search_path='' as $$ begin
 if new.id<>old.id or new.store_id is distinct from old.store_id then raise exception 'DISPLAY_ID_IMMUTABLE' using errcode='22023';end if;return new;
end $$;
revoke all on function kream_private.menu_display_identity() from public,anon,authenticated;
create trigger menu_display_fixed_id before update on public.kream_menu_displays for each row execute function kream_private.menu_display_identity();

insert into public.kream_menu_displays(id,store_id,alias,inches,size_note) values
 ('D01','downtown','Downtown TV 1',null,'Up to 50 in planned'),('D02','downtown','Downtown TV 2',null,'Up to 50 in planned'),('D03','downtown','Downtown TV 3',null,'Up to 50 in planned'),
 ('M01','midland','Midland TV 1',55,null),('M02','midland','Midland TV 2',55,null),('M03','midland','Midland TV 3',55,null),
 ('R01','richmond-hill','Richmond Hill TV 1',32,null),('R02','richmond-hill','Richmond Hill TV 2',32,null),('R03','richmond-hill','Richmond Hill TV 3',32,null),
 ('P01','finch','Pantry TV 1',85,null),('P02','finch','Pantry TV 2',85,null),('T01',null,'Home TV · test',null,'Home TV test');

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('kream-menu-media','kream-menu-media',false,52428800,array['image/jpeg','image/png','image/webp','video/mp4','video/webm']);
create policy menu_object_read on storage.objects for select to authenticated using(bucket_id='kream-menu-media' and kream_private.menu_folder((storage.foldername(name))[1]));
create policy menu_object_insert on storage.objects for insert to authenticated with check(bucket_id='kream-menu-media' and kream_private.menu_folder((storage.foldername(name))[1],true) and name~'^[a-z-]+/[a-f0-9-]+\.(jpg|png|webp|mp4|webm)$');
-- Only unregistered uploads can be removed by their permitted folder manager.
create policy menu_object_remove_orphan on storage.objects for delete to authenticated using(bucket_id='kream-menu-media' and kream_private.menu_folder((storage.foldername(name))[1],true) and not exists(select 1 from public.kream_menu_media m where m.object_path=name));

create or replace function kream_private.menu_manifest(display_key text,playlist_key uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.kream_menu_displays%rowtype;p public.kream_menu_playlists%rowtype;x jsonb;m public.kream_menu_media%rowtype;rows jsonb:='[]';seconds numeric;
begin
 select * into d from public.kream_menu_displays where id=display_key and not archived;
 if not found or not kream_private.menu_store(d.store_id) then raise exception 'MENU_ACCESS_DENIED' using errcode='42501';end if;
 select * into p from public.kream_menu_playlists where id=coalesce(playlist_key,d.draft_playlist_id);
 if not found then raise exception 'PLAYLIST_REQUIRED' using errcode='22023';end if;
 if p.store_id is not null and p.store_id is distinct from d.store_id then raise exception 'PLAYLIST_STORE_MISMATCH' using errcode='22023';end if;
 for x in select value from jsonb_array_elements(p.items) loop
  select * into m from public.kream_menu_media where id=(x->>'mediaId')::uuid and not archived;
  if not found or not(m.folder=any(array_remove(array['common','seasonal','promotions',d.store_id],null))) then raise exception 'MEDIA_STORE_MISMATCH' using errcode='22023';end if;
  seconds:=(x->>'seconds')::numeric;
  if seconds is null or seconds<1 or seconds>3600 or seconds<>trunc(seconds) then raise exception 'INVALID_DURATION' using errcode='22023';end if;
  rows:=rows||jsonb_build_array(jsonb_build_object('mediaId',m.id,'hash',m.hash,'kind',m.kind,'mime',m.mime,'width',m.width,'height',m.height,'seconds',seconds,'productLink',null));
 end loop;
 return jsonb_build_object('schema',1,'playlistId',p.id,'title',p.title,'orientation',d.orientation,'ratio',d.ratio,'fit',d.fit,'items',rows);
end $$;
revoke all on function kream_private.menu_manifest(text,uuid) from public,anon,authenticated;

create or replace function public.kream_menu_admin_snapshot() returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if not kream_private.menu_any() then raise exception 'MENU_ACCESS_DENIED' using errcode='42501';end if;
 select jsonb_build_object('schema',1,'revision',(select coalesce(sum(revision),0) from public.kream_menu_displays)+(select coalesce(sum(revision),0) from public.kream_menu_playlists)+(select count(*) from public.kream_menu_media)+(select count(*) from public.kream_menu_publications)+(select coalesce(sum(case when status='scheduled' then 1 else 2 end),0) from public.kream_menu_schedules),
 'displays',coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'store_id',d.store_id,'alias',d.alias,'inches',d.inches,'sizeEn',d.size_note,'sizeKo',case when d.id='T01' then '집 TV 테스트' when d.inches is null then '50인치 이하 예정' end,'orientation',d.orientation,'ratio',d.ratio,'fit',d.fit,'playlist_id',d.draft_playlist_id,'published_id',d.published_id,'revision',d.revision,'archived',d.archived,'lastSeen',d.last_seen,'lastApplied',d.last_applied,'paired',exists(select 1 from kream_private.menu_devices k where k.display_id=d.id)) order by d.id) from public.kream_menu_displays d where kream_private.menu_store(d.store_id)),'[]'),
 'media',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'title',m.title,'folder',m.folder,'kind',m.kind,'mime',m.mime,'width',m.width,'height',m.height,'duration',m.duration,'bytes',m.bytes,'hash',m.hash,'path',m.object_path,'archived',m.archived,'createdAt',m.created_at) order by m.created_at) from public.kream_menu_media m where kream_private.menu_folder(m.folder)),'[]'),
 'playlists',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'store_id',p.store_id,'title',p.title,'items',p.items,'revision',p.revision,'updatedAt',p.updated_at) order by p.title) from public.kream_menu_playlists p where case when p.store_id is null then kream_private.menu_any() else kream_private.menu_store(p.store_id) end),'[]'),
 'publications',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'displayId',p.display_id,'version',p.version,'manifest',p.manifest,'createdAt',p.created_at,'actor',u.display_name,'restoredFrom',p.restored_from,'scheduled',p.schedule_id) order by p.created_at) from public.kream_menu_publications p join public.kream_menu_displays d on d.id=p.display_id join public.kream_profiles u on u.user_id=p.actor_id where kream_private.menu_store(d.store_id)),'[]'),
 'schedules',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'targets',(select jsonb_agg(d.id) from public.kream_menu_displays d where d.id=any(s.targets) and kream_private.menu_store(d.store_id)),'at',s.starts_at,'status',s.status,'createdAt',s.created_at,'actor',u.display_name,'can_cancel',not exists(select 1 from public.kream_menu_displays d where d.id=any(s.targets) and not kream_private.menu_store(d.store_id))) order by s.starts_at) from public.kream_menu_schedules s join public.kream_profiles u on u.user_id=s.created_by where exists(select 1 from public.kream_menu_displays d where d.id=any(s.targets) and kream_private.menu_store(d.store_id))),'[]'),
 'audit','[]'::jsonb,'settings',jsonb_build_object('timezone','America/Toronto','pollSeconds',30)) into result;
 return result;
end $$;

create or replace function public.kream_menu_save_display(display_key text,changes jsonb,expected_revision bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.kream_menu_displays%rowtype;pid uuid;
begin
 select * into d from public.kream_menu_displays where id=display_key and not archived for update;
 if not found or not kream_private.menu_store(d.store_id) then raise exception 'MENU_ACCESS_DENIED' using errcode='42501';end if;
 if expected_revision is null or d.revision<>expected_revision then raise exception 'MENU_CHANGED' using errcode='40001';end if;
 if jsonb_typeof(changes)<>'object' or exists(select 1 from jsonb_object_keys(changes) k where k<>all(array['alias','orientation','ratio','fit','playlist_id'])) then raise exception 'INVALID_DISPLAY_SETTINGS' using errcode='22023';end if;
 if coalesce(length(trim(changes->>'alias')),0) not between 1 and 100 then raise exception 'INVALID_ALIAS' using errcode='22023';end if;
 pid:=nullif(changes->>'playlist_id','')::uuid;
 if pid is not null and not exists(select 1 from public.kream_menu_playlists p where p.id=pid and (p.store_id is null or p.store_id=d.store_id)) then raise exception 'PLAYLIST_STORE_MISMATCH' using errcode='22023';end if;
 update public.kream_menu_displays set alias=trim(changes->>'alias'),orientation=changes->>'orientation',ratio=changes->>'ratio',fit=changes->>'fit',draft_playlist_id=pid,revision=revision+1 where id=display_key;
 return public.kream_menu_admin_snapshot();
end $$;
-- Bulk draft changes are atomic, with a revision check for every TV.
create or replace function public.kream_menu_save_displays(display_keys text[],playlist_key uuid,expected_revisions jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.kream_menu_displays%rowtype; seen integer:=0;
begin
 if coalesce(cardinality(display_keys),0)=0 then raise exception 'MENU_ACCESS_DENIED' using errcode='42501';end if;
 for d in select * from public.kream_menu_displays where id=any(display_keys) order by id for update loop
  if d.archived or not kream_private.menu_store(d.store_id) then raise exception 'MENU_ACCESS_DENIED' using errcode='42501';end if;
  if d.revision is distinct from (expected_revisions->>d.id)::bigint then raise exception 'MENU_CHANGED' using errcode='40001';end if;
  if not exists(select 1 from public.kream_menu_playlists p where p.id=playlist_key and (p.store_id is null or p.store_id=d.store_id)) then raise exception 'PLAYLIST_STORE_MISMATCH' using errcode='22023';end if;
  update public.kream_menu_displays set draft_playlist_id=playlist_key,revision=revision+1 where id=d.id;
  seen:=seen+1;
 end loop;
 if seen<>(select count(distinct x) from unnest(display_keys) x) then raise exception 'MENU_ACCESS_DENIED' using errcode='42501';end if;
 return public.kream_menu_admin_snapshot();
end $$;
create or replace function public.kream_menu_add_display(store_key text,alias_text text,screen_inches integer default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare prefix text;next_id text;
begin
 if not kream_private.menu_owner() then raise exception 'MENU_ACCESS_DENIED' using errcode='42501';end if;
 prefix:=case store_key when 'downtown' then 'D' when 'midland' then 'M' when 'richmond-hill' then 'R' when 'finch' then 'P' end;
 if prefix is null then raise exception 'INVALID_STORE' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('menu-display-id:'||store_key,0));
 select prefix||lpad((coalesce(max(substring(id from 2)::integer),0)+1)::text,greatest(2,length((coalesce(max(substring(id from 2)::integer),0)+1)::text)),'0') into next_id from public.kream_menu_displays where store_id=store_key;
 insert into public.kream_menu_displays(id,store_id,alias,inches) values(next_id,store_key,trim(alias_text),screen_inches);
 return public.kream_menu_admin_snapshot();
end $$;
create or replace function public.kream_menu_archive_display(display_key text,expected_revision bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.kream_menu_displays%rowtype;
begin
 if not kream_private.menu_owner() then raise exception 'MENU_ACCESS_DENIED' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('menu-schedule-lifecycle',0));
 select * into d from public.kream_menu_displays where id=display_key for update;
 if not found or d.revision is distinct from expected_revision then raise exception 'MENU_CHANGED' using errcode='40001';end if;
 update public.kream_menu_displays set archived=true,revision=revision+1 where id=display_key;
 delete from kream_private.menu_devices where display_id=display_key;
 update public.kream_menu_schedules set status='cancelled',finished_at=now() where display_key=any(targets) and status='scheduled';
 delete from kream_private.menu_schedule_slots where schedule_id in(select id from public.kream_menu_schedules where status='cancelled');
 return public.kream_menu_admin_snapshot();
end $$;

create or replace function public.kream_menu_register_media(object_path text,media_title text,media_mime text,media_bytes bigint,media_width integer,media_height integer,media_duration numeric,media_hash text) returns uuid language plpgsql security definer set search_path='' as $$
declare folder text:=split_part(object_path,'/',1);mid uuid;
begin
 if not kream_private.menu_folder(folder,true) then raise exception 'MENU_ACCESS_DENIED' using errcode='42501';end if;
 if not exists(select 1 from storage.objects o where o.bucket_id='kream-menu-media' and o.name=object_path and (o.metadata->>'size')::bigint=media_bytes and o.metadata->>'mimetype'=media_mime) then raise exception 'MEDIA_UNAVAILABLE' using errcode='22023';end if;
 insert into public.kream_menu_media(folder,object_path,title,kind,mime,bytes,width,height,duration,hash,created_by) values(folder,object_path,left(media_title,150),case when media_mime like 'video/%' then 'video' else 'image' end,media_mime,media_bytes,media_width,media_height,media_duration,media_hash,auth.uid()) returning id into mid;
 return mid;
end $$;
create or replace function public.kream_menu_save_playlist(playlist_key uuid,playlist_title text,store_key text,playlist_items jsonb,expected_revision bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.kream_menu_playlists%rowtype;x jsonb;m public.kream_menu_media%rowtype;q numeric;
begin
 if (store_key is null and not kream_private.menu_owner()) or (store_key is not null and not kream_private.menu_store(store_key)) then raise exception 'MENU_ACCESS_DENIED' using errcode='42501';end if;
 if playlist_key is not null then
  select * into p from public.kream_menu_playlists where id=playlist_key for update;
  if not found or (p.store_id is null and not kream_private.menu_owner()) or (p.store_id is not null and not kream_private.menu_store(p.store_id)) then raise exception 'MENU_ACCESS_DENIED' using errcode='42501';end if;
  if expected_revision is null or p.revision<>expected_revision then raise exception 'MENU_CHANGED' using errcode='40001';end if;
 end if;
 if jsonb_typeof(playlist_items) is distinct from 'array' or jsonb_array_length(playlist_items) not between 1 and 100 then raise exception 'INVALID_PLAYLIST' using errcode='22023';end if;
 for x in select value from jsonb_array_elements(playlist_items) loop
  select * into m from public.kream_menu_media where id=(x->>'mediaId')::uuid and not archived;
  if not found or m.folder<>all(array['common','seasonal','promotions',coalesce(store_key,'')]) then raise exception 'MEDIA_STORE_MISMATCH' using errcode='22023';end if;
  q:=(x->>'seconds')::numeric;if q is null or q<1 or q>3600 or q<>trunc(q) then raise exception 'INVALID_DURATION' using errcode='22023';end if;
 end loop;
 if playlist_key is null then insert into public.kream_menu_playlists(title,store_id,items,created_by) values(trim(playlist_title),store_key,playlist_items,auth.uid());
 else update public.kream_menu_playlists set title=trim(playlist_title),store_id=store_key,items=playlist_items,revision=revision+1,updated_at=now() where id=playlist_key;end if;
 return public.kream_menu_admin_snapshot();
end $$;

create or replace function kream_private.menu_publish_manifest(display_key text,snapshot jsonb,restore_key uuid default null,schedule_key uuid default null) returns uuid language plpgsql security definer set search_path='' as $$
declare d public.kream_menu_displays%rowtype;pid uuid;v bigint;
begin
 select * into d from public.kream_menu_displays where id=display_key and not archived for update;
 if not found or not kream_private.menu_store(d.store_id) then raise exception 'MENU_ACCESS_DENIED' using errcode='42501';end if;
 if jsonb_typeof(snapshot->'items') is distinct from 'array' or jsonb_array_length(snapshot->'items')=0 then raise exception 'INVALID_PLAYLIST' using errcode='22023';end if;
 select coalesce(max(version),0)+1 into v from public.kream_menu_publications where display_id=display_key;
 insert into public.kream_menu_publications(display_id,version,manifest,actor_id,restored_from,schedule_id) values(display_key,v,snapshot,auth.uid(),restore_key,schedule_key) returning id into pid;
 update public.kream_menu_displays set published_id=pid,revision=revision+1 where id=display_key;
 return pid;
end $$;
revoke all on function kream_private.menu_publish_manifest(text,jsonb,uuid,uuid) from public,anon,authenticated;
create or replace function public.kream_menu_publish(display_keys text[],playlist_key uuid default null,restore_key uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare target record;snapshot jsonb;ids text[];
begin
 select array_agg(distinct x order by x) into ids from unnest(display_keys) x;
 if coalesce(cardinality(ids),0) not between 1 and 100 or exists(select 1 from unnest(ids) x left join public.kream_menu_displays d on d.id=x where d.id is null or d.archived or not kream_private.menu_store(d.store_id)) then raise exception 'MENU_ACCESS_DENIED' using errcode='42501';end if;
 if restore_key is not null and cardinality(ids)<>1 then raise exception 'VERSION_NOT_FOUND' using errcode='22023';end if;
 for target in select * from public.kream_menu_displays where id=any(ids) order by id for update loop
  if restore_key is null then snapshot:=kream_private.menu_manifest(target.id,playlist_key);
  else select manifest into snapshot from public.kream_menu_publications where id=restore_key and display_id=target.id;if not found then raise exception 'VERSION_NOT_FOUND' using errcode='22023';end if;end if;
  perform kream_private.menu_publish_manifest(target.id,snapshot,restore_key);
 end loop;
 return public.kream_menu_admin_snapshot();
end $$;
create or replace function public.kream_menu_schedule(display_keys text[],playlist_key uuid,starts_at timestamptz) returns jsonb language plpgsql security definer set search_path='' as $$
declare ids text[];manifests jsonb:='{}';target record;sid uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended('menu-schedule-lifecycle',0));
 select array_agg(distinct x order by x) into ids from unnest(display_keys) x;
 if starts_at is null or starts_at<=clock_timestamp() then raise exception 'INVALID_SCHEDULE_TIME' using errcode='22023';end if;
 if coalesce(cardinality(ids),0) not between 1 and 100 or exists(select 1 from unnest(ids) x left join public.kream_menu_displays d on d.id=x where d.id is null or d.archived or not kream_private.menu_store(d.store_id)) then raise exception 'MENU_ACCESS_DENIED' using errcode='42501';end if;
 for target in select * from public.kream_menu_displays where id=any(ids) order by id for update loop manifests:=manifests||jsonb_build_object(target.id,kream_private.menu_manifest(target.id,playlist_key));end loop;
 insert into public.kream_menu_schedules(targets,manifests,starts_at,created_by) values(ids,manifests,starts_at,auth.uid()) returning id into sid;
 begin insert into kream_private.menu_schedule_slots(display_id,starts_at,schedule_id) select x,starts_at,sid from unnest(ids) x;exception when unique_violation then raise exception 'SCHEDULE_CONFLICT' using errcode='22023';end;
 return public.kream_menu_admin_snapshot();
end $$;
create or replace function public.kream_menu_cancel_schedule(schedule_key uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.kream_menu_schedules%rowtype;
begin
 perform pg_advisory_xact_lock(hashtextextended('menu-schedule-lifecycle',0));
 select * into s from public.kream_menu_schedules where id=schedule_key for update;
 if not found or exists(select 1 from public.kream_menu_displays d where d.id=any(s.targets) and not kream_private.menu_store(d.store_id)) then raise exception 'MENU_ACCESS_DENIED' using errcode='42501';end if;
 if s.status<>'scheduled' then raise exception 'MENU_CHANGED' using errcode='40001';end if;
 update public.kream_menu_schedules set status='cancelled',finished_at=now() where id=schedule_key;delete from kream_private.menu_schedule_slots where schedule_id=schedule_key;
 return public.kream_menu_admin_snapshot();
end $$;

create or replace function public.kream_menu_pair_display(display_key text) returns jsonb language plpgsql security definer set search_path='' as $$
declare key text;d public.kream_menu_displays%rowtype;
begin
 select * into d from public.kream_menu_displays where id=display_key and not archived for update;
 if not found or not kream_private.menu_store(d.store_id) then raise exception 'MENU_ACCESS_DENIED' using errcode='42501';end if;
 key:=encode(extensions.gen_random_bytes(32),'hex');
 insert into kream_private.menu_devices(display_id,key_hash,issued_by) values(display_key,encode(extensions.digest(key,'sha256'),'hex'),auth.uid()) on conflict(display_id) do update set key_hash=excluded.key_hash,issued_by=excluded.issued_by,issued_at=now();
 update public.kream_menu_displays set last_seen=null,last_applied=null,revision=revision+1 where id=display_key;
 return jsonb_build_object('displayId',display_key,'key',key);
end $$;

-- This one anonymous API is intentionally device-key authenticated, scoped to
-- one TV, and cannot read admin data. Keys are sent in POST bodies, not URLs.
create or replace function public.kream_menu_tv_heartbeat(display_key text,device_key text,applied_key uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.kream_menu_displays%rowtype;
begin
 if device_key is null or device_key!~'^[a-f0-9]{64}$' then return jsonb_build_object('revoked',true);end if;
 select v.* into d from public.kream_menu_displays v join kream_private.menu_devices k on k.display_id=v.id where v.id=display_key and not v.archived and k.key_hash=encode(extensions.digest(device_key,'sha256'),'hex');
 if not found then return jsonb_build_object('revoked',true);end if;
 if applied_key is not null and not exists(select 1 from public.kream_menu_publications where id=applied_key and display_id=d.id) then applied_key:=null;end if;
 update public.kream_menu_displays set last_seen=now(),last_applied=applied_key where id=d.id;
 return jsonb_build_object('publication_id',d.published_id,'poll_seconds',30,'revoked',false);
end $$;
revoke all on function public.kream_menu_tv_heartbeat(text,text,uuid) from public;
grant execute on function public.kream_menu_tv_heartbeat(text,text,uuid) to anon,authenticated;

-- Edge-function-only asset manifest. Never grant this to browser roles.
create or replace function public.kream_menu_tv_snapshot(display_key text,device_key text) returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.kream_menu_displays%rowtype;p public.kream_menu_publications%rowtype;
begin
 if device_key is null or device_key!~'^[a-f0-9]{64}$' then raise exception 'DEVICE_REVOKED' using errcode='42501';end if;
 select v.* into d from public.kream_menu_displays v join kream_private.menu_devices k on k.display_id=v.id where v.id=display_key and not v.archived and k.key_hash=encode(extensions.digest(device_key,'sha256'),'hex');
 if not found then raise exception 'DEVICE_REVOKED' using errcode='42501';end if;
 select * into p from public.kream_menu_publications where id=d.published_id;
 if not found then return jsonb_build_object('id',null,'displayId',display_key);end if;
 return jsonb_build_object('id',p.id,'displayId',d.id,'version',p.version,'manifest',p.manifest,'media',(select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'path',m.object_path,'mime',m.mime,'hash',m.hash)),'[]') from public.kream_menu_media m where exists(select 1 from jsonb_array_elements(p.manifest->'items') i where (i->>'mediaId')::uuid=m.id)));
end $$;
revoke all on function public.kream_menu_tv_snapshot(text,text) from public,anon,authenticated;
grant execute on function public.kream_menu_tv_snapshot(text,text) to service_role;

create or replace function kream_private.run_menu_schedules() returns integer language plpgsql security definer set search_path='' as $$
declare s public.kream_menu_schedules%rowtype;d text;done integer:=0;old_sub text:=current_setting('request.jwt.claim.sub',true);old_claims text:=current_setting('request.jwt.claims',true);
begin
 perform pg_advisory_xact_lock(hashtextextended('menu-schedule-lifecycle',0));
 for s in select * from public.kream_menu_schedules where status='scheduled' and starts_at<=clock_timestamp() order by starts_at,id for update skip locked loop
  begin
   perform set_config('request.jwt.claim.sub',s.created_by::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',s.created_by,'role','authenticated')::text,true);
   perform 1 from public.kream_menu_displays where id=any(s.targets) order by id for update;
   foreach d in array s.targets loop perform kream_private.menu_publish_manifest(d,s.manifests->d,null,s.id);end loop;
   update public.kream_menu_schedules set status='published',finished_at=now() where id=s.id;done:=done+1;
  exception when others then update public.kream_menu_schedules set status='failed',finished_at=now(),error=sqlstate where id=s.id;end;
  delete from kream_private.menu_schedule_slots where schedule_id=s.id;
 end loop;
 perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);perform set_config('request.jwt.claims',coalesce(old_claims,''),true);return done;
end $$;
revoke all on function kream_private.run_menu_schedules() from public,anon,authenticated;

-- Explicit grants for authenticated administration; every function checks scope.
do $$ declare signature text;begin
 foreach signature in array array['kream_menu_admin_snapshot()','kream_menu_save_display(text,jsonb,bigint)','kream_menu_save_displays(text[],uuid,jsonb)','kream_menu_add_display(text,text,integer)','kream_menu_archive_display(text,bigint)','kream_menu_register_media(text,text,text,bigint,integer,integer,numeric,text)','kream_menu_save_playlist(uuid,text,text,jsonb,bigint)','kream_menu_publish(text[],uuid,uuid)','kream_menu_schedule(text[],uuid,timestamptz)','kream_menu_cancel_schedule(uuid)','kream_menu_pair_display(text)'] loop
  execute 'revoke all on function public.'||signature||' from public,anon';execute 'grant execute on function public.'||signature||' to authenticated';
 end loop;
end $$;
select cron.schedule('kream-menu-display-schedules','* * * * *','select kream_private.run_menu_schedules()');

-- Pairing is a short-lived authorization handshake. No plaintext device key is stored.
create table kream_private.menu_pair_sessions(
 id uuid primary key default gen_random_uuid(),code text not null unique check(code~'^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$'),secret_hash text not null unique,
 expires_at timestamptz not null default now()+interval '10 minutes',created_at timestamptz not null default now(),
 display_id text references public.kream_menu_displays(id),claimed_by uuid references public.kream_profiles(user_id),claimed_at timestamptz
);
create table kream_private.menu_pair_limits(bucket text primary key,window_at timestamptz not null,hits integer not null);
alter table kream_private.menu_pair_sessions enable row level security;
alter table kream_private.menu_pair_limits enable row level security;
revoke all on kream_private.menu_pair_sessions,kream_private.menu_pair_limits from public,anon,authenticated;
create or replace function kream_private.menu_pair_limit(b text,maximum integer,window_seconds integer) returns boolean language plpgsql security definer set search_path='' as $$
declare n integer;begin
 insert into kream_private.menu_pair_limits(bucket,window_at,hits) values(b,clock_timestamp(),1)
 on conflict(bucket) do update set hits=case when menu_pair_limits.window_at<clock_timestamp()-make_interval(secs=>window_seconds) then 1 else menu_pair_limits.hits+1 end,
 window_at=case when menu_pair_limits.window_at<clock_timestamp()-make_interval(secs=>window_seconds) then clock_timestamp() else menu_pair_limits.window_at end returning hits into n;
 return n<=maximum;
end$$;
revoke all on function kream_private.menu_pair_limit(text,integer,integer) from public,anon,authenticated;
create or replace function public.kream_menu_pair_begin(secret_hash text,network_hash text) returns jsonb language plpgsql security definer set search_path='' as $$
declare p kream_private.menu_pair_sessions%rowtype;c text;alphabet text:='23456789ABCDEFGHJKLMNPQRSTUVWXYZ';bytes bytea;n integer;
begin
 if secret_hash is null or secret_hash!~'^[a-f0-9]{64}$' or network_hash is null or network_hash!~'^[a-f0-9]{64}$' then return jsonb_build_object('error','INVALID_PAIR_SESSION');end if;
 perform pg_advisory_xact_lock(hashtextextended('menu-pair:'||secret_hash,0));
 select * into p from kream_private.menu_pair_sessions q where q.secret_hash=kream_menu_pair_begin.secret_hash and q.expires_at>clock_timestamp();
 if found then return jsonb_build_object('id',p.id,'code',p.code,'expiresAt',p.expires_at);end if;
 if not kream_private.menu_pair_limit('network:'||network_hash,20,3600) or not kream_private.menu_pair_limit('global',300,3600) then return jsonb_build_object('error','PAIR_RATE_LIMIT');end if;
 delete from kream_private.menu_pair_sessions where expires_at<clock_timestamp()-interval '1 day';
 delete from kream_private.menu_pair_limits where window_at<clock_timestamp()-interval '1 day';
 for n in 1..5 loop
  c:='';bytes:=extensions.gen_random_bytes(8);
  for i in 0..7 loop c:=c||substr(alphabet,(get_byte(bytes,i)%32)+1,1);end loop;
  begin
   insert into kream_private.menu_pair_sessions(code,secret_hash) values(c,kream_menu_pair_begin.secret_hash) returning * into p;
   return jsonb_build_object('id',p.id,'code',p.code,'expiresAt',p.expires_at);
  exception when unique_violation then null;end;
 end loop;
 return jsonb_build_object('error','PAIR_RATE_LIMIT');
end$$;
create or replace function public.kream_menu_pair_poll(session_id uuid,secret_hash text) returns jsonb language plpgsql security definer set search_path='' as $$
declare p kream_private.menu_pair_sessions%rowtype;d public.kream_menu_displays%rowtype;begin
 select * into p from kream_private.menu_pair_sessions q where q.id=session_id and q.secret_hash=kream_menu_pair_poll.secret_hash;
 if not found or p.expires_at<=clock_timestamp() then return jsonb_build_object('status','expired');end if;
 if p.display_id is null then return jsonb_build_object('status','waiting');end if;
 select v.* into d from public.kream_menu_displays v join kream_private.menu_devices k on k.display_id=v.id where v.id=p.display_id and not v.archived and k.key_hash=p.secret_hash;
 if not found then return jsonb_build_object('status','revoked');end if;
 return jsonb_build_object('status','paired','displayId',d.id,'alias',d.alias);
end$$;
revoke all on function public.kream_menu_pair_begin(text,text),public.kream_menu_pair_poll(uuid,text) from public,anon,authenticated;
grant execute on function public.kream_menu_pair_begin(text,text),public.kream_menu_pair_poll(uuid,text) to service_role;

create or replace function public.kream_menu_claim_code(pair_code text,display_key text,expected_revision bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare p kream_private.menu_pair_sessions%rowtype;d public.kream_menu_displays%rowtype;c text:=upper(regexp_replace(coalesce(pair_code,''),'[[:space:]-]','','g'));
begin
 if auth.uid() is null or not kream_private.menu_any() then raise exception 'MENU_ACCESS_DENIED' using errcode='42501';end if;
 if not kream_private.menu_pair_limit('claim:'||auth.uid()::text,10,60) then return jsonb_build_object('error','PAIR_RATE_LIMIT');end if;
 if c!~'^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$' then return jsonb_build_object('error','PAIR_CODE_INVALID');end if;
 -- Always lock the display first, matching all other device mutation lock order.
 select * into d from public.kream_menu_displays where id=display_key and not archived for update;
 if not found or not kream_private.menu_store(d.store_id) then raise exception 'MENU_ACCESS_DENIED' using errcode='42501';end if;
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
commit;
