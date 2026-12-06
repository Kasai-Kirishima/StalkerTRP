update public.player_game_saves
   set character_data = coalesce(character_data, '{}'::jsonb)
                       || jsonb_build_object('serverId', server_id::text)
 where character_data->>'serverId' is distinct from server_id::text;

alter table public.player_game_saves
  drop constraint if exists player_game_saves_character_server_match;

alter table public.player_game_saves
  add constraint player_game_saves_character_server_match
  check (
    jsonb_typeof(character_data) = 'object'
    and character_data->>'serverId' = server_id::text
  );
