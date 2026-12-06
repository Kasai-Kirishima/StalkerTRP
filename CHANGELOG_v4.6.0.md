# v4.6.0 — Supabase online

- Replaced temporary Realtime Broadcast-only chat with persistent chat rows stored in Supabase Postgres.
- Added a database-triggered Realtime subscription to new chat records and initial chat-history loading after joining a server.
- Added RLS visibility rules for server-wide, faction-only and same-location chat.
- Added server ownership to the server browser and reject Supabase secret/service-role keys in the client connection form (including legacy service_role JWTs).
- Improved presence updates and transmit 2D scene coordinates so other players are placed at their shared position in the illustrated scene.
- Added a full Russian setup guide and refreshed README troubleshooting.
- Added online integration tests and updated the service-worker cache.

## Limitations

This version synchronizes lobby membership, live presence, 2D positions and chat. Inventory, quests, NPC state and the rest of game simulation remain client-local. A real server-authoritative world and secure cloud saves are not part of this release.
