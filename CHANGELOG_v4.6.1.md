# v4.6.1 — Supabase Realtime SQL permission fix

- Removed `ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY`; Supabase already enables RLS on this internally owned table.
- Kept the Realtime Presence RLS policies (`CREATE POLICY` / `DROP POLICY`).
- Updated setup instructions with the `42501 must be owner of table messages` explanation and a read-only RLS check.
- Bumped service-worker cache name so clients fetch updated assets.
