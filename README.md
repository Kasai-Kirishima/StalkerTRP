# STALKER Cordon v4.6.3 — 2D Online

This release uses the existing **StalkerTRP** Supabase project as the shared online backend. The project URL and public publishable key are included in `src/config/online-config.js`; players never paste connection details.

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
- Realtime player Presence and 2D coordinates.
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

See `SUPABASE_SETUP_RU.md` for the concise owner setup checklist and `CHANGELOG_v4.6.3.md` for release notes.
