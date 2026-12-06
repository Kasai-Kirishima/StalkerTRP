-- STALKER Cordon 2D online backend for Supabase.
-- Safe for a browser client: use only the public publishable key (or legacy anon key).
-- NEVER put sb_secret_*, service_role, database passwords, or JWT secrets in the game.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- ------------------------------------------------------------
-- 1) Public server browser. Only signed-in (including anonymous)
-- Supabase users can create a server; owner_id is enforced by RLS.
-- ------------------------------------------------------------
create table if not exists public.game_servers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 3 and 28),
  region text not null default 'EU',
  max_players integer not null default 16 check (max_players between 2 and 16),
  owner_name text not null default 'Сталкер',
  owner_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.game_servers add column if not exists owner_id uuid references auth.users(id) on delete set null;
alter table public.game_servers enable row level security;
drop policy if exists "Public can view game servers" on public.game_servers;
drop policy if exists "Public can create game servers" on public.game_servers;
drop policy if exists "Authenticated players can view servers" on public.game_servers;
drop policy if exists "Players create their own servers" on public.game_servers;
create policy "Authenticated players can view servers" on public.game_servers
  for select to authenticated using (true);
create policy "Players create their own servers" on public.game_servers
  for insert to authenticated with check (
    owner_id = (select auth.uid()) and char_length(name) between 3 and 28 and max_players between 2 and 16
  );
grant select, insert on public.game_servers to authenticated;

-- ------------------------------------------------------------
-- 2) Anonymous player profile. Supabase Auth supplies a stable
-- browser identity; no email/password is required for this prototype.
-- ------------------------------------------------------------
create table if not exists public.online_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  player_name text not null default 'Сталкер',
  faction text not null default 'loner' check (faction in ('loner','bandit','military')),
  server_id uuid references public.game_servers(id) on delete set null,
  location_id text,
  area_id text,
  updated_at timestamptz not null default now()
);
alter table public.online_profiles enable row level security;
drop policy if exists "Players can read their own online profile" on public.online_profiles;
create policy "Players can read their own online profile" on public.online_profiles
  for select to authenticated using (user_id = (select auth.uid()));
grant select on public.online_profiles to authenticated;

create or replace function public.set_online_context(
  p_server_id uuid, p_location_id text, p_area_id text, p_player_name text, p_faction text
) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Нужна анонимная авторизация Supabase.'; end if;
  if p_faction not in ('loner','bandit','military') then raise exception 'Неизвестная группировка.'; end if;
  if not exists (select 1 from public.game_servers s where s.id = p_server_id) then
    raise exception 'Сервер не найден. Обнови список серверов.';
  end if;
  if p_location_id is not null and p_location_id !~ '^[a-z0-9-]{1,48}$' then
    raise exception 'Некорректный идентификатор локации.';
  end if;
  insert into public.online_profiles(user_id, player_name, faction, server_id, location_id, area_id, updated_at)
  values(auth.uid(), left(coalesce(nullif(trim(p_player_name),''),'Сталкер'),32), p_faction, p_server_id, p_location_id, p_area_id, now())
  on conflict(user_id) do update set
    player_name=excluded.player_name, faction=excluded.faction, server_id=excluded.server_id,
    location_id=excluded.location_id, area_id=excluded.area_id, updated_at=now();
end; $$;
revoke all on function public.set_online_context(uuid,text,text,text,text) from public;
grant execute on function public.set_online_context(uuid,text,text,text,text) to authenticated;

-- ------------------------------------------------------------
-- 3) Persistent multiplayer text chat.
-- scope='global' is server-wide; 'faction' is same-faction only;
-- 'location' is visible only to players currently in that location.
-- ------------------------------------------------------------
create table if not exists public.game_chat_messages (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.game_servers(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  player_name text not null default 'Сталкер',
  faction text not null check (faction in ('loner','bandit','military')),
  scope text not null check (scope in ('global','faction','location')),
  location_id text,
  body text not null check (char_length(body) between 1 and 240),
  created_at timestamptz not null default now(),
  check ((scope = 'location' and location_id is not null) or scope <> 'location')
);
create index if not exists game_chat_server_created_idx on public.game_chat_messages(server_id, created_at desc);
alter table public.game_chat_messages enable row level security;
revoke all on public.game_chat_messages from anon, authenticated;
grant select on public.game_chat_messages to authenticated;
drop policy if exists "Players read chat visible to their profile" on public.game_chat_messages;
create policy "Players read chat visible to their profile" on public.game_chat_messages
  for select to authenticated using (
    exists (
      select 1 from public.online_profiles p
      where p.user_id = (select auth.uid())
        and p.server_id = game_chat_messages.server_id
        and (
          game_chat_messages.scope = 'global'
          or (game_chat_messages.scope = 'faction' and game_chat_messages.faction = p.faction)
          or (game_chat_messages.scope = 'location' and game_chat_messages.location_id = p.location_id)
        )
    )
  );

create or replace function public.send_game_chat(
  p_scope text, p_text text, p_player_name text default 'Сталкер'
) returns public.game_chat_messages
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_profile public.online_profiles;
  v_message public.game_chat_messages;
  v_text text := btrim(coalesce(p_text,''));
  v_scope text := coalesce(p_scope,'global');
begin
  if auth.uid() is null then raise exception 'Нужна авторизация Supabase.'; end if;
  select * into v_profile from public.online_profiles where user_id = auth.uid();
  if v_profile.user_id is null or v_profile.server_id is null then raise exception 'Сначала войди на игровой сервер.'; end if;
  if v_scope not in ('global','faction','location') then raise exception 'Неизвестный канал чата.'; end if;
  if v_scope = 'location' and v_profile.location_id is null then raise exception 'Сначала войди в игровую локацию.'; end if;
  if char_length(v_text) < 1 or char_length(v_text) > 240 then raise exception 'Сообщение должно быть длиной от 1 до 240 символов.'; end if;
  if v_text ~* '(https?://|www[.]|[[:alnum:]._%+-]+@[[:alnum:].-]+[.][[:alpha:]]{2,})' then raise exception 'Ссылки и адреса электронной почты отключены.'; end if;
  if v_text ~ '([+]?[0-9][0-9 ()-]{8,}[0-9])' then raise exception 'Не отправляй личные номера телефонов в игровой чат.'; end if;
  if exists (select 1 from public.game_chat_messages m where m.user_id = auth.uid() and m.created_at > now() - interval '1500 milliseconds') then
    raise exception 'Не отправляй сообщения слишком часто.';
  end if;
  insert into public.game_chat_messages(server_id,user_id,player_name,faction,scope,location_id,body)
  values(v_profile.server_id,auth.uid(),left(coalesce(nullif(trim(p_player_name),''),v_profile.player_name),32),v_profile.faction,
    v_scope,case when v_scope='location' then v_profile.location_id else null end,v_text)
  returning * into v_message;
  return v_message;
end; $$;
revoke all on function public.send_game_chat(text,text,text) from public;
grant execute on function public.send_game_chat(text,text,text) to authenticated;

-- Activate persistent chat events in Supabase Realtime (safe to rerun).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'game_chat_messages'
     ) then
    execute 'alter publication supabase_realtime add table public.game_chat_messages';
  end if;
end $$;

-- ------------------------------------------------------------
-- 4) Private Presence channel for players on the same server.
-- Realtime -> Allow public access must be OFF in project settings.
-- ------------------------------------------------------------
-- Supabase already enables RLS on realtime.messages.
-- Do not ALTER TABLE here: Supabase owns this internal table.
-- Managing policies below is supported without changing table ownership.
drop policy if exists "Cordon members can receive own server channels" on realtime.messages;
drop policy if exists "Cordon members can send own server channels" on realtime.messages;
drop policy if exists "Cordon players can receive server presence" on realtime.messages;
drop policy if exists "Cordon players can publish server presence" on realtime.messages;
create policy "Cordon players can receive server presence" on realtime.messages
  for select to authenticated using (
    extension = 'presence' and exists (
      select 1 from public.online_profiles p
      where p.user_id = (select auth.uid())
        and realtime.topic() = 'cordon-server-' || p.server_id::text
    )
  );
create policy "Cordon players can publish server presence" on realtime.messages
  for insert to authenticated with check (
    extension = 'presence' and exists (
      select 1 from public.online_profiles p
      where p.user_id = (select auth.uid())
        and realtime.topic() = 'cordon-server-' || p.server_id::text
    )
  );

-- Public backpacks placed in a location. Contents are never readable directly;
-- security-definer RPCs enforce same-server/same-location and password checks.
create table if not exists public.world_stashes (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.game_servers(id) on delete cascade,
  location_id text not null,
  area_id text,
  owner_id uuid not null references auth.users(id) on delete cascade,
  owner_name text not null default 'Сталкер',
  title text not null default 'Рюкзак-тайник',
  bag_type text not null check (bag_type in ('open','secure')),
  is_locked boolean not null default false,
  password_hash text,
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  created_at timestamptz not null default now(),
  check ((bag_type = 'secure' and is_locked and password_hash is not null) or (bag_type = 'open' and not is_locked and password_hash is null))
);
alter table public.world_stashes enable row level security;
-- Direct table access is always denied; all operations use validated RPCs below.
drop policy if exists "No direct stash table access" on public.world_stashes;
create policy "No direct stash table access" on public.world_stashes
  for all to authenticated using (false) with check (false);

create or replace function public.list_world_stashes(p_server_id uuid, p_location_id text)
returns table(id uuid, title text, owner_name text, locked boolean, bag_type text, item_count integer, area_id text)
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_profile public.online_profiles;
begin
  select * into v_profile from public.online_profiles where user_id=auth.uid();
  if v_profile.user_id is null or v_profile.server_id <> p_server_id or v_profile.location_id is distinct from p_location_id then
    raise exception 'Тайники видны только игрокам в этой локации на том же сервере.';
  end if;
  return query select s.id, s.title, s.owner_name, s.is_locked, s.bag_type,
    case when s.is_locked and s.owner_id <> auth.uid() then -1 else jsonb_array_length(s.items) end,
    s.area_id
  from public.world_stashes s where s.server_id=p_server_id and s.location_id=p_location_id order by s.created_at;
end; $$;
revoke all on function public.list_world_stashes(uuid,text) from public;
grant execute on function public.list_world_stashes(uuid,text) to authenticated;

create or replace function public.create_world_stash(
  p_server_id uuid, p_location_id text, p_area_id text, p_title text, p_bag_type text, p_password text
) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_profile public.online_profiles; v_row public.world_stashes;
begin
  select * into v_profile from public.online_profiles where user_id=auth.uid();
  if v_profile.user_id is null or v_profile.server_id <> p_server_id or v_profile.location_id is distinct from p_location_id then
    raise exception 'Сначала войди на сервер и перейди в нужную локацию.';
  end if;
  if p_bag_type not in ('open','secure') then raise exception 'Неизвестный тип рюкзака.'; end if;
  if p_bag_type='secure' and char_length(coalesce(p_password,'')) < 4 then raise exception 'Пароль должен содержать минимум 4 символа.'; end if;
  if (select count(*) from public.world_stashes where owner_id=auth.uid() and server_id=p_server_id) >= 4 then
    raise exception 'На одном сервере можно разместить не больше четырёх рюкзаков.';
  end if;
  insert into public.world_stashes(server_id,location_id,area_id,owner_id,owner_name,title,bag_type,is_locked,password_hash)
  values(p_server_id,p_location_id,p_area_id,auth.uid(),v_profile.player_name,left(coalesce(nullif(p_title,''),'Рюкзак-тайник'),36),p_bag_type,p_bag_type='secure',
    case when p_bag_type='secure' then extensions.crypt(p_password,extensions.gen_salt('bf')) else null end)
  returning * into v_row;
  return jsonb_build_object('id',v_row.id,'title',v_row.title,'owner_name',v_row.owner_name,'locked',v_row.is_locked,'bag_type',v_row.bag_type,'items',v_row.items,'area_id',v_row.area_id,'owner',true);
end; $$;
revoke all on function public.create_world_stash(uuid,text,text,text,text,text) from public;
grant execute on function public.create_world_stash(uuid,text,text,text,text,text) to authenticated;

create or replace function public.read_world_stash(p_stash_id uuid, p_password text default '')
returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_profile public.online_profiles; v_row public.world_stashes;
begin
  select * into v_row from public.world_stashes where id=p_stash_id;
  if v_row.id is null then raise exception 'Рюкзак уже исчез.'; end if;
  select * into v_profile from public.online_profiles where user_id=auth.uid();
  if v_profile.user_id is null or v_profile.server_id <> v_row.server_id or v_profile.location_id is distinct from v_row.location_id then
    raise exception 'Нужно находиться рядом с этим тайником на том же сервере.';
  end if;
  if v_row.is_locked and v_row.owner_id <> auth.uid() and extensions.crypt(coalesce(p_password,''),v_row.password_hash) <> v_row.password_hash then
    raise exception 'Пароль не подошёл. Содержимое защищённого рюкзака закрыто.';
  end if;
  return jsonb_build_object('id',v_row.id,'title',v_row.title,'owner_id',v_row.owner_id,'owner_name',v_row.owner_name,'locked',v_row.is_locked,'bag_type',v_row.bag_type,'items',v_row.items,'area_id',v_row.area_id,'owner',v_row.owner_id=auth.uid());
end; $$;
revoke all on function public.read_world_stash(uuid,text) from public;
grant execute on function public.read_world_stash(uuid,text) to authenticated;

create or replace function public.mutate_world_stash(
  p_stash_id uuid, p_action text, p_item_id text default '', p_quantity integer default 1, p_password text default ''
) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_profile public.online_profiles; v_row public.world_stashes; v_items jsonb; v_qty integer; v_found boolean := false; v_entry jsonb; v_result jsonb;
begin
  select * into v_row from public.world_stashes where id=p_stash_id for update;
  if v_row.id is null then raise exception 'Рюкзак уже исчез.'; end if;
  select * into v_profile from public.online_profiles where user_id=auth.uid();
  if v_profile.user_id is null or v_profile.server_id <> v_row.server_id or v_profile.location_id is distinct from v_row.location_id then
    raise exception 'Нужно находиться рядом с этим тайником на том же сервере.';
  end if;
  if v_row.is_locked and v_row.owner_id <> auth.uid() and extensions.crypt(coalesce(p_password,''),v_row.password_hash) <> v_row.password_hash then
    raise exception 'Пароль не подошёл. Содержимое защищённого рюкзака закрыто.';
  end if;
  if p_action='steal' then
    if v_row.owner_id=auth.uid() then raise exception 'Это твой рюкзак. Забрать его можно только после того, как вынесешь содержимое.'; end if;
    if v_row.is_locked then raise exception 'Защищённый рюкзак нельзя унести без пароля.'; end if;
    v_result:=jsonb_build_object('stolen',true,'bag_type',v_row.bag_type,'items',v_row.items,'title',v_row.title);
    delete from public.world_stashes where id=p_stash_id;
    return v_result;
  end if;
  if p_action not in ('deposit','withdraw') then raise exception 'Неизвестное действие с тайником.'; end if;
  if p_item_id !~ '^[a-z0-9-]{1,48}$' then raise exception 'Некорректный предмет.'; end if;
  if coalesce(p_quantity,0)<1 or p_quantity>20 then raise exception 'Количество должно быть от 1 до 20.'; end if;
  v_items:=v_row.items;
  select coalesce((select (entry->>'qty')::integer from jsonb_array_elements(v_items) entry where entry->>'id'=p_item_id),0) into v_qty;
  if p_action='withdraw' and v_qty<p_quantity then raise exception 'В тайнике недостаточно этого предмета.'; end if;
  if p_action='deposit' then
    if v_qty>0 then
      select jsonb_agg(case when entry->>'id'=p_item_id then jsonb_set(entry,'{qty}',to_jsonb(v_qty+p_quantity)) else entry end) into v_items from jsonb_array_elements(v_items) entry;
    else v_items:=v_items || jsonb_build_array(jsonb_build_object('id',p_item_id,'qty',p_quantity)); end if;
  else
    select jsonb_agg(case when entry->>'id'=p_item_id and (entry->>'qty')::integer>p_quantity then jsonb_set(entry,'{qty}',to_jsonb((entry->>'qty')::integer-p_quantity)) else entry end)
      into v_items from jsonb_array_elements(v_items) entry where not (entry->>'id'=p_item_id and (entry->>'qty')::integer=p_quantity);
    v_items:=coalesce(v_items,'[]'::jsonb);
  end if;
  update public.world_stashes set items=v_items where id=p_stash_id;
  return jsonb_build_object('id',v_row.id,'title',v_row.title,'owner_id',v_row.owner_id,'owner_name',v_row.owner_name,'locked',v_row.is_locked,'bag_type',v_row.bag_type,'items',v_items,'area_id',v_row.area_id,'owner',v_row.owner_id=auth.uid());
end; $$;
revoke all on function public.mutate_world_stash(uuid,text,text,integer,text) from public;
grant execute on function public.mutate_world_stash(uuid,text,text,integer,text) to authenticated;

-- Enable Realtime in the Supabase dashboard. The SQL above adds persistent chat
-- to supabase_realtime; private Presence uses the RLS policies created above.
-- Enable Anonymous Sign-Ins under Authentication -> Sign In / Providers.

-- ------------------------------------------------------------
-- v4.6.3: live server list, capacity, heartbeat and clean leave.
-- Keep these as SECURITY DEFINER RPCs with a fixed search_path;
-- every call verifies auth.uid() and is granted only to authenticated.
-- ------------------------------------------------------------
create or replace function public.list_game_servers()
returns table (
  id uuid, name text, region text, max_players integer,
  created_at timestamptz, owner_name text, online_players bigint
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null then raise exception 'Нужна авторизация игрока.'; end if;
  return query
  select s.id, s.name, s.region, s.max_players, s.created_at, s.owner_name,
         count(p.user_id)::bigint
    from public.game_servers s
    left join public.online_profiles p
      on p.server_id=s.id and p.updated_at > now()-interval '90 seconds'
   group by s.id
   order by s.created_at desc
   limit 50;
end;
$$;
revoke all on function public.list_game_servers() from public, anon;
grant execute on function public.list_game_servers() to authenticated;

create or replace function public.heartbeat_online_profile(p_server_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null then raise exception 'Нужна авторизация игрока.'; end if;
  update public.online_profiles set updated_at=now()
   where user_id=auth.uid() and server_id=p_server_id;
  if not found then raise exception 'Профиль игрока не найден на этом сервере.'; end if;
end;
$$;
revoke all on function public.heartbeat_online_profile(uuid) from public, anon;
grant execute on function public.heartbeat_online_profile(uuid) to authenticated;

create or replace function public.leave_online_server()
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null then raise exception 'Нужна авторизация игрока.'; end if;
  update public.online_profiles
     set server_id=null, location_id=null, area_id=null, updated_at=now()
   where user_id=auth.uid();
end;
$$;
revoke all on function public.leave_online_server() from public, anon;
grant execute on function public.leave_online_server() to authenticated;

create or replace function public.set_online_context(
  p_server_id uuid, p_location_id text, p_area_id text, p_player_name text, p_faction text
) returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_server public.game_servers;
  v_active_players integer;
  v_clean_name text := left(regexp_replace(coalesce(nullif(trim(p_player_name),''),'Сталкер'), '[<>]', '', 'g'), 32);
begin
  if auth.uid() is null then raise exception 'Нужна авторизация Supabase.'; end if;
  if p_faction not in ('loner','bandit','military') then raise exception 'Неизвестная группировка.'; end if;
  if p_location_id is not null and p_location_id !~ '^[a-z0-9-]{1,48}$' then raise exception 'Некорректный идентификатор локации.'; end if;
  if p_area_id is not null and p_area_id !~ '^[a-z0-9-]{1,64}$' then raise exception 'Некорректный идентификатор подлокации.'; end if;

  select * into v_server from public.game_servers where id=p_server_id for update;
  if v_server.id is null then raise exception 'Сервер не найден. Обнови список серверов.'; end if;

  select count(*)::integer into v_active_players
    from public.online_profiles p
   where p.server_id=p_server_id and p.user_id<>auth.uid()
     and p.updated_at > now()-interval '90 seconds';
  if v_active_players >= v_server.max_players then raise exception 'На сервере нет свободных мест.'; end if;

  insert into public.online_profiles(user_id,player_name,faction,server_id,location_id,area_id,updated_at)
  values(auth.uid(),v_clean_name,p_faction,p_server_id,p_location_id,p_area_id,now())
  on conflict(user_id) do update set
    player_name=excluded.player_name, faction=excluded.faction,
    server_id=excluded.server_id, location_id=excluded.location_id,
    area_id=excluded.area_id, updated_at=now();

  update public.game_servers
     set owner_name=v_clean_name
   where id=p_server_id and owner_id=auth.uid();
end;
$$;
revoke all on function public.set_online_context(uuid,text,text,text,text) from public, anon;
grant execute on function public.set_online_context(uuid,text,text,text,text) to authenticated;

-- Server-side chat identity is authoritative: clients cannot impersonate a different display name.
create or replace function public.send_game_chat(
  p_scope text, p_text text, p_player_name text default 'Сталкер'
) returns public.game_chat_messages
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_profile public.online_profiles;
  v_message public.game_chat_messages;
  v_text text := btrim(coalesce(p_text,''));
  v_scope text := coalesce(p_scope,'global');
begin
  if auth.uid() is null then raise exception 'Нужна авторизация Supabase.'; end if;
  select * into v_profile from public.online_profiles where user_id=auth.uid();
  if v_profile.user_id is null or v_profile.server_id is null then raise exception 'Сначала войди на игровой сервер.'; end if;
  if v_scope not in ('global','faction','location') then raise exception 'Неизвестный канал чата.'; end if;
  if v_scope='location' and v_profile.location_id is null then raise exception 'Сначала войди в игровую локацию.'; end if;
  if char_length(v_text)<1 or char_length(v_text)>240 then raise exception 'Сообщение должно быть длиной от 1 до 240 символов.'; end if;
  if v_text ~* '(https?://|www[.]|[[:alnum:]._%+-]+@[[:alnum:].-]+[.][[:alpha:]]{2,})' then raise exception 'Ссылки и адреса электронной почты отключены.'; end if;
  if v_text ~ '([+]?[0-9][0-9 ()-]{8,}[0-9])' then raise exception 'Не отправляй личные номера телефонов в игровой чат.'; end if;
  if exists(select 1 from public.game_chat_messages m where m.user_id=auth.uid() and m.created_at>now()-interval '1500 milliseconds') then
    raise exception 'Не отправляй сообщения слишком часто.';
  end if;
  insert into public.game_chat_messages(server_id,user_id,player_name,faction,scope,location_id,body)
  values(v_profile.server_id,auth.uid(),left(v_profile.player_name,32),v_profile.faction,v_scope,
         case when v_scope='location' then v_profile.location_id else null end,v_text)
  returning * into v_message;
  return v_message;
end;
$$;
revoke all on function public.send_game_chat(text,text,text) from public, anon;
grant execute on function public.send_game_chat(text,text,text) to authenticated;

alter function public.create_world_stash(uuid,text,text,text,text,text) set search_path=pg_catalog,public,extensions;
alter function public.list_world_stashes(uuid,text) set search_path=pg_catalog,public;
alter function public.mutate_world_stash(uuid,text,text,integer,text) set search_path=pg_catalog,public,extensions;
alter function public.read_world_stash(uuid,text) set search_path=pg_catalog,public,extensions;
alter function public.send_game_chat(text,text,text) set search_path=pg_catalog,public;
alter function public.set_online_context(uuid,text,text,text,text) set search_path=pg_catalog,public;

create index if not exists online_profiles_server_updated_idx on public.online_profiles(server_id,updated_at desc);
create index if not exists game_chat_messages_user_created_idx on public.game_chat_messages(user_id,created_at desc);

create index if not exists game_servers_owner_id_idx on public.game_servers(owner_id);
create index if not exists world_stashes_owner_id_idx on public.world_stashes(owner_id);
create index if not exists world_stashes_server_id_idx on public.world_stashes(server_id);

-- ------------------------------------------------------------
-- 7) Private per-player character and game saves.
-- Other players never receive this payload; their public scene presence
-- is delivered separately through the server's Presence channel.
-- ------------------------------------------------------------
create table if not exists public.player_game_saves (
  user_id uuid not null references auth.users(id) on delete cascade,
  server_id uuid not null references public.game_servers(id) on delete cascade,
  character_id text not null check (char_length(character_id) between 1 and 64),
  character_data jsonb not null default '{}'::jsonb check (jsonb_typeof(character_data) = 'object' and character_data->>'serverId' = server_id::text),
  game_state jsonb not null default '{}'::jsonb check (jsonb_typeof(game_state) = 'object'),
  updated_at timestamptz not null default now(),
  primary key (user_id, server_id)
);
update public.player_game_saves
   set character_data = coalesce(character_data, '{}'::jsonb)
                       || jsonb_build_object('serverId', server_id::text)
 where character_data->>'serverId' is distinct from server_id::text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname='player_game_saves_character_server_match' and conrelid='public.player_game_saves'::regclass) then
    alter table public.player_game_saves add constraint player_game_saves_character_server_match
      check (jsonb_typeof(character_data)='object' and character_data->>'serverId'=server_id::text);
  end if;
end $$;
alter table public.player_game_saves enable row level security;
drop policy if exists "Players read their own game save" on public.player_game_saves;
create policy "Players read their own game save" on public.player_game_saves
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Players create their own game save while joined" on public.player_game_saves;
create policy "Players create their own game save while joined" on public.player_game_saves
  for insert to authenticated with check (
    user_id = (select auth.uid()) and exists (
      select 1 from public.online_profiles p where p.user_id = (select auth.uid())
        and p.server_id = player_game_saves.server_id
    )
  );
drop policy if exists "Players update their own game save while joined" on public.player_game_saves;
create policy "Players update their own game save while joined" on public.player_game_saves
  for update to authenticated using (
    user_id = (select auth.uid()) and exists (
      select 1 from public.online_profiles p where p.user_id = (select auth.uid())
        and p.server_id = player_game_saves.server_id
    )
  ) with check (
    user_id = (select auth.uid()) and exists (
      select 1 from public.online_profiles p where p.user_id = (select auth.uid())
        and p.server_id = player_game_saves.server_id
    )
  );
grant select, insert, update on public.player_game_saves to authenticated;
revoke all on public.player_game_saves from anon;
create index if not exists player_game_saves_server_updated_idx
  on public.player_game_saves(server_id, updated_at desc);
