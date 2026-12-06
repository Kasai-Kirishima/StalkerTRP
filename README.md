# STALKER Cordon v4.5.1 — 2D edition

This release uses an illustrated 2D scene for the entire game.

## Presentation and gameplay
- Each location displays its existing background artwork, with transparent full-body character and mutant sprites.
- Nearby NPC sprites are clickable and open the character's dialogue.
- The player's appearance is shown as a separate character cut-out when an appearance image is available.
- Encounters use the existing turn-based combat logic and illustrated enemy panels.
- The PDA map, inventory, equipment, item dropping, free-text NPC dialogue, quests, containers and saves remain available.
- The same scene layout adapts to PC and mobile screens, with compact touch-friendly controls.

## Run
Serve this folder from a local web server (ES modules and service workers require HTTP/HTTPS). For example:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000`.

## Tests

```bash
npm test
```

Tests cover startup, core game flows, illustrated scene rendering, NPC dialogue, combat interface, inventory, mobile movement controls and PDA navigation.


## v4.4.2 — 2D walking, NPCs, Game Master log and Supabase online

- Removed the personal portrait icon from the in-game HUD and PDA header; the 2D character sprite remains in the location scene.
- NPCs now have saved sub-location assignments and move between rooms and outdoor areas within their current main location. Special story characters keep authored starting areas.
- Latest Game Master response stays visible in the location panel. Responses are also recorded as `ГЕЙМ-МАСТЕР` entries in the PDA message log.
- Added a Supabase lobby with server creation, server list, Realtime presence, location visibility and server chat.
- To enable online: create a Supabase project, run `supabase/schema.sql` in SQL Editor, then enter the project URL and public anon/publishable key in the game. Never use a `service_role` key or database password in the browser.
- This is an online lobby/presence prototype: player presence, location and chat sync; inventory, NPC state, quests and encounters remain local per client.

- Added continuous 2D walking with WASD / arrow keys and a holdable on-screen D-pad. Player position is saved within the scene; movement is paused during turn-based encounters. Closing the PDA always returns to the location scene so walking controls are visible again. Movement is currently within the active illustrated scene; transitions between major locations still use the existing route/map system rather than a seamless world.
- Local-location chat appears in the location scene and is delivered only to players on the same server and in the same main location. PDA radio offers server-wide and faction-only channels.


## v4.5.1 — text and PDA route navigation
- Text commands such as `иду к хутору`, `иду на ферму`, or `иду на АТП` start a route and advance one connected location at a time. The short word `ферма` resolves to the farm location.
- Repeating `иду туда` or `иду дальше` advances the active route without typing the destination again.
- The PDA map lets the player select any visible location, start a route, see the next waypoint, continue the route, or cancel it.
- The location HUD now keeps the active destination visible and offers a one-tap continue action. The action field explains destination commands and `иду туда` continuation.
- Text commands such as `иду в домик`, `иду к костру`, or `иду в гараж` switch to the matching sub-location within the current illustrated scene.
- NPC destinations are rechecked while travelling so a character who roams to another location is not treated as already reached. NPCs in the same main location can be approached directly into their current sub-location.
- This remains connected-location travel, not a single seamless overworld; movement within each illustrated 2D scene remains controlled by WASD/arrows or the touch pad.
