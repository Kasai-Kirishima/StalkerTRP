# Changelog — v4.7.1

## Server-specific player profiles

- Every online server now has its own character profile for each authenticated player.
- Joining a server restores only the character saved for that exact server.
- A new server prompts the player to create a separate character, faction, appearance and starter loadout.
- Offline characters are no longer silently reused on every new server.
- Local legacy character migration is restricted to the last server it was previously used on.
- Cloud profile reads explicitly filter by `user_id` and `server_id`; cloud writes verify `character.serverId` before upsert.
- Existing cloud save rows were tagged with their actual `server_id` without deleting or resetting any game progress.
- RLS continues to limit profile and game-state reads/writes to the authenticated owner.
