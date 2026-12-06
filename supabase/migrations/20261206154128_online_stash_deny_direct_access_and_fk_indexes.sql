-- Direct table access is denied; all stash operations use validated RPCs.
drop policy if exists "No direct stash table access" on public.world_stashes;
create policy "No direct stash table access"
  on public.world_stashes
  for all
  to authenticated
  using (false)
  with check (false);

create index if not exists game_servers_owner_id_idx
  on public.game_servers(owner_id);
create index if not exists world_stashes_owner_id_idx
  on public.world_stashes(owner_id);
create index if not exists world_stashes_server_id_idx
  on public.world_stashes(server_id);
