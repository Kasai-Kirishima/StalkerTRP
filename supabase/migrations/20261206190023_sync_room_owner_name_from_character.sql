create or replace function public.set_online_context(
  p_server_id uuid,
  p_location_id text,
  p_area_id text,
  p_player_name text,
  p_faction text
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

  select * into v_server from public.game_servers where id = p_server_id for update;
  if v_server.id is null then raise exception 'Сервер не найден. Обнови список серверов.'; end if;

  select count(*)::integer into v_active_players
    from public.online_profiles p
   where p.server_id = p_server_id and p.user_id <> auth.uid()
     and p.updated_at > now() - interval '90 seconds';
  if v_active_players >= v_server.max_players then raise exception 'На сервере нет свободных мест.'; end if;

  insert into public.online_profiles(user_id, player_name, faction, server_id, location_id, area_id, updated_at)
  values(auth.uid(), v_clean_name, p_faction, p_server_id, p_location_id, p_area_id, now())
  on conflict(user_id) do update set
    player_name = excluded.player_name,
    faction = excluded.faction,
    server_id = excluded.server_id,
    location_id = excluded.location_id,
    area_id = excluded.area_id,
    updated_at = now();

  update public.game_servers
     set owner_name = v_clean_name
   where id = p_server_id and owner_id = auth.uid();
end;
$$;
revoke all on function public.set_online_context(uuid,text,text,text,text) from public, anon;
grant execute on function public.set_online_context(uuid,text,text,text,text) to authenticated;
