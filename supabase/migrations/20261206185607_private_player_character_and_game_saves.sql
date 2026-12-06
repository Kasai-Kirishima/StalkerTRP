create table if not exists public.player_game_saves (
  user_id uuid not null references auth.users(id) on delete cascade,
  server_id uuid not null references public.game_servers(id) on delete cascade,
  character_id text not null check (char_length(character_id) between 1 and 64),
  character_data jsonb not null default '{}'::jsonb check (jsonb_typeof(character_data) = 'object'),
  game_state jsonb not null default '{}'::jsonb check (jsonb_typeof(game_state) = 'object'),
  updated_at timestamptz not null default now(),
  primary key (user_id, server_id)
);

alter table public.player_game_saves enable row level security;

drop policy if exists "Players read their own game save" on public.player_game_saves;
create policy "Players read their own game save"
  on public.player_game_saves for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Players create their own game save while joined" on public.player_game_saves;
create policy "Players create their own game save while joined"
  on public.player_game_saves for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.online_profiles p
      where p.user_id = (select auth.uid())
        and p.server_id = player_game_saves.server_id
    )
  );

drop policy if exists "Players update their own game save while joined" on public.player_game_saves;
create policy "Players update their own game save while joined"
  on public.player_game_saves for update to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.online_profiles p
      where p.user_id = (select auth.uid())
        and p.server_id = player_game_saves.server_id
    )
  )
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.online_profiles p
      where p.user_id = (select auth.uid())
        and p.server_id = player_game_saves.server_id
    )
  );

grant select, insert, update on public.player_game_saves to authenticated;
revoke all on public.player_game_saves from anon;
create index if not exists player_game_saves_server_updated_idx
  on public.player_game_saves(server_id, updated_at desc);
