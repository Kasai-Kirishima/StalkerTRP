# STALKER Cordon v4.3.0 — 2D edition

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

Tests cover startup, core game flows, illustrated scene rendering, NPC dialogue, combat interface, inventory and mobile layout.
