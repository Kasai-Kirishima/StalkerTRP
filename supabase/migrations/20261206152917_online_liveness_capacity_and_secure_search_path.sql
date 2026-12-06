create or replace function public.list_game_servers()
returns table (id uuid,name text,region text,max_players integer,created_at timestamptz,owner_name text,online_players bigint)
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if auth.uid() is null then raise exception 'Нужна авторизация игрока.'; end if;
 return query select s.id,s.name,s.region,s.max_players,s.created_at,s.owner_name,count(p.user_id)::bigint
 from public.game_servers s left join public.online_profiles p on p.server_id=s.id and p.updated_at>now()-interval '90 seconds'
 group by s.id order by s.created_at desc limit 50;
end; $$;
revoke all on function public.list_game_servers() from public,anon;
grant execute on function public.list_game_servers() to authenticated;

create or replace function public.heartbeat_online_profile(p_server_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if auth.uid() is null then raise exception 'Нужна авторизация игрока.'; end if;
 update public.online_profiles set updated_at=now() where user_id=auth.uid() and server_id=p_server_id;
 if not found then raise exception 'Профиль игрока не найден на этом сервере.'; end if;
end; $$;
revoke all on function public.heartbeat_online_profile(uuid) from public,anon;
grant execute on function public.heartbeat_online_profile(uuid) to authenticated;

create or replace function public.leave_online_server()
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if auth.uid() is null then raise exception 'Нужна авторизация игрока.'; end if;
 update public.online_profiles set server_id=null,location_id=null,area_id=null,updated_at=now() where user_id=auth.uid();
end; $$;
revoke all on function public.leave_online_server() from public,anon;
grant execute on function public.leave_online_server() to authenticated;

create or replace function public.set_online_context(p_server_id uuid,p_location_id text,p_area_id text,p_player_name text,p_faction text)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_server public.game_servers; v_active_players integer;
begin
 if auth.uid() is null then raise exception 'Нужна авторизация Supabase.'; end if;
 if p_faction not in ('loner','bandit','military') then raise exception 'Неизвестная группировка.'; end if;
 if p_location_id is not null and p_location_id !~ '^[a-z0-9-]{1,48}$' then raise exception 'Некорректный идентификатор локации.'; end if;
 if p_area_id is not null and p_area_id !~ '^[a-z0-9-]{1,64}$' then raise exception 'Некорректный идентификатор подлокации.'; end if;
 select * into v_server from public.game_servers where id=p_server_id for update;
 if v_server.id is null then raise exception 'Сервер не найден. Обнови список серверов.'; end if;
 select count(*)::integer into v_active_players from public.online_profiles p where p.server_id=p_server_id and p.user_id<>auth.uid() and p.updated_at>now()-interval '90 seconds';
 if v_active_players>=v_server.max_players then raise exception 'На сервере нет свободных мест.'; end if;
 insert into public.online_profiles(user_id,player_name,faction,server_id,location_id,area_id,updated_at)
 values(auth.uid(),left(regexp_replace(coalesce(nullif(trim(p_player_name),''),'Сталкер'),'[<>]','','g'),32),p_faction,p_server_id,p_location_id,p_area_id,now())
 on conflict(user_id) do update set player_name=excluded.player_name,faction=excluded.faction,server_id=excluded.server_id,location_id=excluded.location_id,area_id=excluded.area_id,updated_at=now();
end; $$;
revoke all on function public.set_online_context(uuid,text,text,text,text) from public,anon;
grant execute on function public.set_online_context(uuid,text,text,text,text) to authenticated;

alter function public.create_world_stash(uuid,text,text,text,text,text) set search_path=pg_catalog,public,extensions;
alter function public.list_world_stashes(uuid,text) set search_path=pg_catalog,public;
alter function public.mutate_world_stash(uuid,text,text,integer,text) set search_path=pg_catalog,public,extensions;
alter function public.read_world_stash(uuid,text) set search_path=pg_catalog,public,extensions;
create index if not exists online_profiles_server_updated_idx on public.online_profiles(server_id,updated_at desc);
create index if not exists game_chat_messages_user_created_idx on public.game_chat_messages(user_id,created_at desc);
