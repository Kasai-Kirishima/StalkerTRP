create or replace function public.send_game_chat(p_scope text,p_text text,p_player_name text default 'Сталкер')
returns public.game_chat_messages language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_profile public.online_profiles; v_message public.game_chat_messages; v_text text:=btrim(coalesce(p_text,'')); v_scope text:=coalesce(p_scope,'global');
begin
 if auth.uid() is null then raise exception 'Нужна авторизация Supabase.'; end if;
 select * into v_profile from public.online_profiles where user_id=auth.uid();
 if v_profile.user_id is null or v_profile.server_id is null then raise exception 'Сначала войди на игровой сервер.'; end if;
 if v_scope not in ('global','faction','location') then raise exception 'Неизвестный канал чата.'; end if;
 if v_scope='location' and v_profile.location_id is null then raise exception 'Сначала войди в игровую локацию.'; end if;
 if char_length(v_text)<1 or char_length(v_text)>240 then raise exception 'Сообщение должно быть длиной от 1 до 240 символов.'; end if;
 if v_text ~* '(https?://|www[.]|[[:alnum:]._%+-]+@[[:alnum:].-]+[.][[:alpha:]]{2,})' then raise exception 'Ссылки и адреса электронной почты отключены.'; end if;
 if v_text ~ '([+]?[0-9][0-9 ()-]{8,}[0-9])' then raise exception 'Не отправляй личные номера телефонов в игровой чат.'; end if;
 if exists(select 1 from public.game_chat_messages m where m.user_id=auth.uid() and m.created_at>now()-interval '1500 milliseconds') then raise exception 'Не отправляй сообщения слишком часто.'; end if;
 insert into public.game_chat_messages(server_id,user_id,player_name,faction,scope,location_id,body)
 values(v_profile.server_id,auth.uid(),left(v_profile.player_name,32),v_profile.faction,v_scope,case when v_scope='location' then v_profile.location_id else null end,v_text)
 returning * into v_message;
 return v_message;
end; $$;
revoke all on function public.send_game_chat(text,text,text) from public,anon;
grant execute on function public.send_game_chat(text,text,text) to authenticated;
alter function public.send_game_chat(text,text,text) set search_path=pg_catalog,public;
