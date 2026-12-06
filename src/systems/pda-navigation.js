export const PDA_TABS = ['map','stats','player','messages','quests','contacts','encyclopedia','help'];

/** Open the PDA on its last valid page; closing it always returns to the location scene. */
export function togglePda(ui, game) {
  if (!ui || !game) return { ok: false, reason: 'Игра ещё не запущена.' };
  if (!ui.pdaOpen && game.activeEncounter) {
    return { ok: false, reason: 'Во время столкновения КПК недоступен.' };
  }
  ui.pdaOpen = !ui.pdaOpen;
  if (ui.pdaOpen) {
    if (!PDA_TABS.includes(ui.tab)) ui.tab = 'map';
  } else {
    ui.tab = 'location';
  }
  return { ok: true, open: ui.pdaOpen, tab: ui.tab };
}
