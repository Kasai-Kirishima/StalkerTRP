-- STALKER Cordon online foundation for Supabase.
-- Use only the public anon/publishable key in the browser. Never expose service_role/secret keys.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.game_servers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 3 and 28),
  region text not null default 'EU',
  max_players integer not null default 16 check (max_players between 2 and 16),
  owner_name text not null default 'Сталкер',
  created_at timestamptz not null default now()
);
alter table public.game_servers enable row level security;
drop policy if exists "Public can view game servers" on public.game_servers;
create policy "Public can view game servers" on public.game_servers for select to anon, authenticated using (true);
drop policy if exists "Public can create game servers" on public.game_servers;
create policy "Public can create game servers" on public.game_servers for insert to anon, authenticated with check (char_length(name) between 3 and 28 and max_players between 2 and 16);

-- Lightweight anonymous profiles. The anonymous Supabase user ID is a stable
-- browser identity; it is not an email/account and can be lost when browser data is cleared.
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
create policy "Players can read their own online profile" on public.online_profiles for select to authenticated using (user_id = auth.uid());

create or replace function public.set_online_context(
  p_server_id uuid, p_location_id text, p_area_id text, p_player_name text, p_faction text
) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Нужна анонимная авторизация Supabase.'; end if;
  if p_faction not in ('loner','bandit','military') then raise exception 'Неизвестная группировка.'; end if;
  insert into public.online_profiles(user_id, player_name, faction, server_id, location_id, area_id, updated_at)
  values(auth.uid(), left(coalesce(nullif(p_player_name,''),'Сталкер'),32), p_faction, p_server_id, p_location_id, p_area_id, now())
  on conflict(user_id) do update set
    player_name=excluded.player_name, faction=excluded.faction, server_id=excluded.server_id,
    location_id=excluded.location_id, area_id=excluded.area_id, updated_at=now();
end; $$;
revoke all on function public.set_online_context(uuid,text,text,text,text) from public;
grant execute on function public.set_online_context(uuid,text,text,text,text) to authenticated;

-- Private Realtime channels: one room for presence, one per location, a server-wide
-- PDA radio, and faction-only PDA channels. Realtime's Allow public access setting
-- should be OFF in the Supabase dashboard for these policies to be enforced.
alter table realtime.messages enable row level security;
drop policy if exists "Cordon members can receive own server channels" on realtime.messages;
create policy "Cordon members can receive own server channels" on realtime.messages
for select to authenticated using (
  exists (
    select 1 from public.online_profiles p
    where p.user_id = auth.uid() and (
      realtime.topic() = 'cordon-server-' || p.server_id::text
      or realtime.topic() = 'cordon-server-' || p.server_id::text || '-radio-global'
      or (p.location_id is not null and realtime.topic() = 'cordon-server-' || p.server_id::text || '-location-' || p.location_id)
      or realtime.topic() = 'cordon-server-' || p.server_id::text || '-radio-faction-' || p.faction
    )
  )
);
drop policy if exists "Cordon members can send own server channels" on realtime.messages;
create policy "Cordon members can send own server channels" on realtime.messages
for insert to authenticated with check (
  exists (
    select 1 from public.online_profiles p
    where p.user_id = auth.uid() and (
      (extension = 'presence' and realtime.topic() = 'cordon-server-' || p.server_id::text)
      or (extension = 'broadcast' and (
        realtime.topic() = 'cordon-server-' || p.server_id::text || '-radio-global'
        or (p.location_id is not null and realtime.topic() = 'cordon-server-' || p.server_id::text || '-location-' || p.location_id)
        or realtime.topic() = 'cordon-server-' || p.server_id::text || '-radio-faction-' || p.faction
      ))
    )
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
-- No direct table policies: all reads/writes must use the RPCs below.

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

-- Enable Realtime for Broadcast/Presence in the Supabase dashboard. Also enable
-- Anonymous Sign-Ins under Authentication -> Providers -> Anonymous.
