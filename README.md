# STALKER Cordon v4.6.0 — 2D edition with Supabase online

This build keeps the illustrated 2D game and adds a working Supabase client integration for online servers, player presence, persistent chat history, location chat and faction radio.

## Online features in v4.6.0

- Connects to a Supabase project from the Online / Servers screen.
- Creates a temporary anonymous Supabase Auth identity automatically; no email or password is needed for this prototype.
- Lists servers and lets players create or join a server.
- Tracks players through Supabase Realtime Presence. Their main location, sub-location and 2D scene position are shared; players in the same scene appear in the 2D view.
- Saves chat messages in `public.game_chat_messages`, so the recent history remains visible after reconnecting.
- Offers three chat scopes: all players on the server, current location, and only the player's faction.
- Enforces visibility on the database side with Row Level Security (RLS). A client cannot use a browser-side filter to read another faction's radio.
- Limits chat messages to 240 characters and blocks links, email addresses and phone-number-like strings. Keep real names, addresses and other private details out of public game chat.
- Keeps player inventory, quest progress and NPC state local. This is not yet a fully authoritative shared world.

## Connect Supabase — step by step

### 1. Create a Supabase project

Open [Supabase Dashboard](https://supabase.com/dashboard), create a project and wait until its database is ready.

### 2. Install the online database schema

1. Open the project → **SQL Editor** → **New query**.
2. Open this project's `supabase/schema.sql` file.
3. Copy the entire SQL file into the editor.
4. Press **Run** and make sure the query finishes without an error.

The script creates the server list, anonymous player profiles, chat history and the RLS policies used by Presence and chat. It is written so it can be run again when updating an existing project.

### 3. Enable anonymous sign-in

In the Supabase Dashboard, open **Authentication → Sign In / Providers** (the exact label may vary) and enable **Anonymous Sign-Ins**. The game uses `signInAnonymously()` to create a temporary player identity without collecting email or password.

Important: anonymous identities are tied to this browser's stored session. Clearing browser data, signing out or switching devices can create a different identity. This prototype does not yet provide account recovery or character-cloud-save migration.

### 4. Set Realtime privacy

Open **Realtime → Settings** and turn **Allow public access** OFF so the private Presence channel checks the RLS policies created by the SQL script. The persistent chat table is added to the `supabase_realtime` publication by the SQL script.

### 5. Copy the public project credentials

Open the project's **Connect** dialog and copy:

- **Project URL**, usually `https://<project-ref>.supabase.co`
- **Publishable key**, usually starting with `sb_publishable_...`

A legacy public `anon` key also works. In the game, open **Online / Servers**, paste the URL and public key, and press **Connect**.

Only a public publishable key (or legacy anon key) belongs in browser code. Never use a key beginning with `sb_secret_`, a legacy `service_role` key, or a database password. Supabase documents the publishable key as intended for browser/mobile clients when RLS is configured; secret keys bypass RLS and must remain server-side.

### 6. Create or join a server

After the connection status changes to **CONNECTED**:

1. Enter a name and create a server, or choose one from the list.
2. Press **Join**.
3. Other players who join the same server appear in the player list. If they are in the same main location and sub-location, their markers appear in the 2D scene.
4. Use the location radio in the scene for players in the same main location. Use the PDA message tab for server-wide or faction-only messages.

For friends to connect, they need the same game build, the same Supabase Project URL and the same public key. Host the game over HTTPS (or localhost for local testing); do not open `index.html` directly as a `file://` URL.

## Troubleshooting

- **Anonymous sign-in failed**: enable Anonymous Sign-Ins in Authentication settings.
- **Table / relation not found**: run the full `supabase/schema.sql` in SQL Editor.
- **Permission denied / RLS**: re-run the schema, confirm it completed without errors, and keep Realtime public access disabled.
- **Presence channel does not connect**: verify Realtime is enabled for the project and `Allow public access` is OFF.
- **Chat history does not update**: check that `game_chat_messages` appears in the `supabase_realtime` publication. The schema script attempts to add it automatically.
- **Friends cannot see each other**: verify that they joined the same server and that their game clients use the same main location. The scene markers also require the same sub-location.

## Run locally

Serve this folder over HTTP/HTTPS (ES modules and service workers require a web server):

```bash
python -m http.server 8000
```

Then open `http://localhost:8000`.

## Tests

```bash
npm test
```

Tests cover startup, game flows, 2D movement and navigation, Supabase configuration validation, rejection of secret keys, chat validation and required backend/RLS schema objects.

## Current online limitations

The server list, player presence, 2D positions and text chat are online. The SQL file retains database functions for world stashes from the earlier prototype, but the in-game stash placement and inventory interface is not wired to those functions yet. The main game simulation is still client-local: inventories, quests, NPC positions, sleeping/rest state and world events are not authoritative shared data. Secure cloud saves and synchronized encounter state are not part of this release.
