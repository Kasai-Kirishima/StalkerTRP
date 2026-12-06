const MIN_X = 2;
const MAX_X = 92;
const MIN_Y = 0;
const MAX_Y = 48;
const STEP = 2.1;

export function ensureScenePosition(game) {
  if (!game?.player) return { x: 12, y: 0 };
  const current = game.player.scenePosition || {};
  const x = Number(current.x);
  const y = Number(current.y);
  game.player.scenePosition = {
    x: Number.isFinite(x) ? Math.min(MAX_X, Math.max(MIN_X, x)) : 12,
    y: Number.isFinite(y) ? Math.min(MAX_Y, Math.max(MIN_Y, y)) : 0
  };
  return game.player.scenePosition;
}

export function moveScenePlayer(game, dx, dy, step = STEP) {
  if (!game?.player) return { ok: false, reason: 'Персонаж ещё не загружен.' };
  if (game.activeEncounter) return { ok: false, reason: 'Во время столкновения свободное перемещение недоступно.' };
  const xDir = Math.sign(Number(dx) || 0);
  const yDir = Math.sign(Number(dy) || 0);
  if (!xDir && !yDir) return { ok: false, reason: 'Не задано направление.' };
  const position = ensureScenePosition(game);
  const length = xDir && yDir ? Math.SQRT1_2 : 1;
  const next = {
    x: Math.min(MAX_X, Math.max(MIN_X, position.x + xDir * step * length)),
    y: Math.min(MAX_Y, Math.max(MIN_Y, position.y + yDir * step * length))
  };
  const moved = Math.abs(next.x - position.x) > 0.001 || Math.abs(next.y - position.y) > 0.001;
  game.player.scenePosition = next;
  return { ok: moved, x: next.x, y: next.y, reason: moved ? '' : 'Дальше в этом направлении пройти нельзя.' };
}

export function setScenePlayerPosition(game, x, y) {
  if (!game?.player) return { ok: false };
  game.player.scenePosition = {
    x: Math.min(MAX_X, Math.max(MIN_X, Number(x) || 12)),
    y: Math.min(MAX_Y, Math.max(MIN_Y, Number(y) || 0))
  };
  return { ok: true, ...game.player.scenePosition };
}
