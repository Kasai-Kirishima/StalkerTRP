# STALKER Cordon v4.6.2 — 2D edition with one-time online configuration

This build keeps the 2D game and the Supabase online client. **Players do not enter a Project URL or API key.** The game automatically connects to one shared backend configured once by the build owner.

## Current state of this ZIP

The included `src/config/online-config.js` intentionally has blank values because no hosted Supabase project has been provisioned for this game. This archive therefore does **not** contain a live public server. The online screen reports this clearly and does not pretend that multiplayer is connected. Once the owner configures a real project and republishes the build, all players can open Online / Servers and create or join rooms without entering credentials.

## One-time setup by the build owner

1. Create one Supabase project in the owner’s Dashboard.
2. Copy the Project URL and a **Publishable key** (or legacy public `anon` key).
3. Put those public client values into `src/config/online-config.js`:

```js
export const ONLINE_CONFIG = Object.freeze({
  projectUrl: 'https://YOUR-PROJECT.supabase.co',
  publishableKey: 'sb_publishable_YOUR_PUBLIC_KEY'
});
```

4. Run the entire `supabase/schema.sql` in the project’s SQL Editor.
5. Enable **Authentication → Sign In / Providers → Anonymous Sign-Ins**.
6. Turn **Realtime → Settings → Allow public access** OFF.
7. Publish the updated game over HTTPS.

Never put `sb_secret_...`, `service_role`, or a database password in the browser build. The publishable key is designed for public clients and must be constrained by RLS.

## What the online prototype supports

- server room list and room creation/joining;
- anonymous temporary player sessions;
- Realtime player presence and 2D position in a shared scene;
- persistent room chat, faction channel, and location chat.

## Not yet synchronized

Inventories, quest progress, NPC state, sleep, combat outcomes and the full world simulation remain local to each browser. This is a room/presence/chat prototype, not yet an authoritative shared world or a dedicated game server. Region is a room label, not a separate physical server.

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

See `SUPABASE_SETUP_RU.md` for the owner-only one-time setup and `CHANGELOG_v4.6.2.md` for this release.
