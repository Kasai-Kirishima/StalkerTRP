/**
 * Each online server owns an independent character profile for the current
 * Supabase account. Legacy local characters can only be claimed by the last
 * server they were used on, never silently copied to a different server.
 */
export function findServerProfile(characters, serverId, activeCharacterId = null, lastServerId = null) {
  const serverKey = String(serverId || '');
  if (!serverKey) return null;
  const list = Array.isArray(characters) ? characters : [];
  const exact = list.find(character => String(character?.serverId || '') === serverKey);
  if (exact) return exact;

  // One-time migration for saves made before profiles had a serverId field.
  // Only migrate the currently active legacy character back to its last server.
  if (String(lastServerId || '') !== serverKey || !activeCharacterId) return null;
  const legacy = list.find(character => character?.id === activeCharacterId && !character?.serverId && character?.game);
  if (legacy) legacy.serverId = serverKey;
  return legacy || null;
}

export function serverProfileStorageKey(userId, serverId) {
  const user = String(userId || '').trim();
  const server = String(serverId || '').trim();
  if (!user || !server) throw new Error('Для серверного профиля нужны ID аккаунта и сервера.');
  return `${user}:${server}`;
}
