# STALKER Cordon v4.7.0 — 2D Online Co-op

This release keeps the illustrated 2D game and its shared Supabase room/chat layer. The local player is not drawn on their own location background; only other connected players are shown there. Keyboard arrows, WASD and the on-screen direction pad are removed. Movement is initiated with natural-language text commands or by selecting a destination in the PDA and continuing the route there.

## Text and PDA navigation

Examples: `пошёл в подвал`, `пошёл в деревню`, `иду на ферму`, `иду к Волку`, `иду дальше`, `иду туда`. A command to another main location creates a route one connected leg at a time. A command to a room or sub-location changes the current sub-location. The PDA map can mark a destination, display the next waypoint and continue or cancel the route.

## Expanded event-aware NPC dialogue

NPCs now answer a larger set of natural phrasings, with an automated suite of 100 player questions covering recent events, people nearby, current world conditions, time of day and player progression. Additional live topics cover emission status and the last recorded find. Responses can use actual game state and journal events, including:

- Emission warnings, an active emission and its end.
- Newly accepted and completed quests.
- Arrival at a new location and recent discoveries.
- Current time, weather, local hazards and NPCs in the current sub-location.
- Player rank, reputation, completed tasks, health, hunger and thirst.

Ordinary greetings and conversations can also include a relevant urgent event, rather than showing unrelated canned text. The NPC's faction and identity still affect the tone of their replies.

## Player flow

1. Open **Онлайн / серверы**.
2. The game signs in with a temporary anonymous Supabase identity and loads the room list.
3. Press **Создать сервер** or join an available room.
4. When a room is created, its owner is joined automatically.

The room browser refreshes every 20 seconds while open. It shows active player counts, blocks rooms already at capacity, and checks capacity again inside PostgreSQL when a player joins. Online profiles heartbeat every 30 seconds; leaving a room releases the slot immediately, while crashed tabs expire from the count after 90 seconds.

## Supabase project

- Project: `StalkerTRP`
- Project ref: `upukrvyqihgefjzipvnj`
- Region: `eu-west-1`
- Project URL: configured in the build
- Client credential: a Supabase **publishable** key, designed for public browser apps

Never place a Supabase secret key, `service_role` key, or database password in browser code. Authorization is enforced with RLS and authenticated RPC functions.

The live project has the game tables, RLS policies, server room capacity/heartbeat RPCs, secure stash RPCs, private server Presence policies, and persistent chat. The two online migrations are mirrored in `supabase/migrations/`; the full reproducible schema is `supabase/schema.sql`.

## Online features included

- Shared room browser, room creation, joining, and owner auto-join.
- Anonymous player identity; no email or password form.
- Realtime player Presence; other players are visible in the local 2D scene, while the local character is not drawn on their own background.
- Persistent server-wide, faction, and current-location chat.
- Server-side player-name resolution for chat; the message sender cannot choose a different name per message.
- Room capacity and stale-session cleanup.
- Database-side shared stash functions with password-hash support.

## One project setting to verify

The Supabase dashboard setting for **Authentication → Sign In / Providers → Anonymous Sign-Ins** must be ON. The game uses `signInAnonymously()` and does not request player email or password. The private Presence design expects **Realtime → Settings → Allow public access** to be OFF. These dashboard toggles cannot be read or changed through the database migration, so verify them once in the owner dashboard.

## What is not a shared authoritative world yet

This is a room/presence/chat multiplayer layer, not a dedicated simulation server. Character inventory, quest progress, NPC state, sleeping, local game time, and most game events still belong to each browser save. The 2D players and chat are synchronized; the entire game world is not.

## Run locally

Serve the folder over HTTP/HTTPS (ES modules and service workers require a web server):

```bash
python -m http.server 8000
```

Then open `http://localhost:8000`.

## Tests

```bash
npm test
```

See `SUPABASE_SETUP_RU.md` for the owner setup checklist and `CHANGELOG_v4.7.0.md` for the current release notes.


## v4.7.0 online play flow

- Joining a server now routes directly into the character flow or the 2D game scene.
- Players without a character are prompted to create one; after choosing a starter loadout they are automatically returned to the pending server and enter the Zone.
- The server creator is routed through the same flow, so a room is no longer just a chat lobby.
- Per-player character metadata and game state are backed up to `public.player_game_saves`, scoped to the authenticated owner and server with RLS. Cloud state is restored on a later join from another device.
- Public Presence still shares only the display identity and current location/sub-location; other players remain visible while the local player remains hidden from their own scene.
- The in-game inventory, quests, NPC state and dialogue remain private to each player. Server chat and existing server stash RPCs remain shared. This release does not yet implement shared NPC/quest world-state or synchronized player combat.
