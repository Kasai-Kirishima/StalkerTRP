# v4.6.2 — no per-player Supabase setup

- Removed the Project URL and publishable-key fields from the player-facing online screen.
- The online screen automatically connects to the single backend configured by the build owner.
- Added a single deployment config at `src/config/online-config.js`.
- Removed Supabase connection details from player local saves.
- Added a clear offline notice when the build owner has not provisioned a shared backend yet.
- Players can still create/join rooms after the owner configures and publishes the shared backend once.

**Important:** this ZIP does not contain a hosted Supabase project. The config values are intentionally blank; cross-device online play cannot be enabled until a real project is provisioned and configured once.
