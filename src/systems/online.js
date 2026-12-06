const SUPABASE_MODULE_URL = 'https://esm.sh/@supabase/supabase-js@2';

let client = null;
let activeChannel = null;
let activePlayerId = null;
let latestPresence = null;
let presenceTimer = null;
let onPlayersChanged = null;
let onChatMessage = null;
let chatChannels = new Map();
let activeServerId = null;
let activeFaction = 'loner';
let activeLocationId = null;
let lastContextKey = '';
let lastChatSentAt = 0;
let openStashPassword = '';

function normalizeServer(row) {
  return {
    id: String(row.id), name: String(row.name || 'Без названия'),
    region: String(row.region || 'EU'), maxPlayers: Number(row.max_players || 16),
    createdAt: row.created_at || null, ownerName: String(row.owner_name || 'Сталкер')
  };
}

export function validateSupabaseConfig(url, anonKey) {
  let parsed;
  try { parsed = new URL(String(url || '').trim()); } catch { return 'Укажи корректный URL проекта Supabase.'; }
  if (!['https:', 'http:'].includes(parsed.protocol) || !parsed.hostname) return 'URL Supabase должен начинаться с https://.';
  if (!String(anonKey || '').trim()) return 'Вставь публичный anon/publishable key проекта Supabase.';
  if (String(anonKey).trim().length < 20) return 'Ключ выглядит слишком коротким. Нужен публичный anon/publishable key.';
  return null;
}

export async function connectSupabase(url, anonKey) {
  const invalid = validateSupabaseConfig(url, anonKey);
  if (invalid) throw new Error(invalid);
  const { createClient } = await import(SUPABASE_MODULE_URL);
  client = createClient(String(url).trim().replace(/\/$/, ''), String(anonKey).trim(), {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    realtime: { params: { eventsPerSecond: 8 } }
  });
  const { data: sessionData } = await client.auth.getSession();
  if (!sessionData?.session) {
    const { error: authError } = await client.auth.signInAnonymously();
    if (authError) throw new Error(`В Supabase включи Anonymous Sign-ins: ${authError.message}`);
  }
  const { data, error } = await client.from('game_servers')
    .select('id,name,region,max_players,created_at,owner_name')
    .order('created_at', { ascending: false }).limit(50);
  if (error) throw new Error(`Supabase подключён, но список серверов недоступен: ${error.message}`);
  return (data || []).map(normalizeServer);
}

export function isSupabaseConnected() { return !!client; }

export async function refreshOnlineServers() {
  if (!client) throw new Error('Сначала подключись к Supabase.');
  const { data, error } = await client.from('game_servers').select('id,name,region,max_players,created_at,owner_name').order('created_at', { ascending: false }).limit(50);
  if (error) throw new Error(error.message);
  return (data || []).map(normalizeServer);
}

export async function createOnlineServer({ name, region = 'EU', maxPlayers = 16, ownerName = 'Сталкер' }) {
  if (!client) throw new Error('Сначала подключись к Supabase.');
  const cleanName = String(name || '').trim().slice(0, 28);
  if (cleanName.length < 3) throw new Error('Название сервера должно содержать минимум 3 символа.');
  const safeMax = Math.max(2, Math.min(16, Number(maxPlayers) || 16));
  const { data, error } = await client.from('game_servers').insert({
    name: cleanName, region: String(region || 'EU').slice(0, 12), max_players: safeMax,
    owner_name: String(ownerName || 'Сталкер').slice(0, 32)
  }).select('id,name,region,max_players,created_at,owner_name').single();
  if (error) throw new Error(error.message);
  return normalizeServer(data);
}

function readPresence() {
  if (!activeChannel) return [];
  const players = [];
  for (const [key, entries] of Object.entries(activeChannel.presenceState() || {})) {
    const latest = Array.isArray(entries) ? entries[entries.length - 1] : null;
    if (latest) players.push({ playerId: String(latest.player_id || key), ...latest });
  }
  return players;
}

function chatTopic(scope, value = '') {
  if (!activeServerId) throw new Error('Сначала войди на сервер.');
  if (scope === 'location') {
    const location = String(value || activeLocationId || '').replace(/[^a-z0-9-]/gi, '').slice(0, 48);
    if (!location) throw new Error('Не определена текущая локация.');
    return `cordon-server-${activeServerId}-location-${location}`;
  }
  if (scope === 'faction') return `cordon-server-${activeServerId}-radio-faction-${activeFaction}`;
  return `cordon-server-${activeServerId}-radio-global`;
}

async function subscribeChatChannel(scope, value = '') {
  if (!client || !activeServerId) return null;
  const topic = chatTopic(scope, value);
  if (chatChannels.has(topic)) return chatChannels.get(topic);
  const channel = client.channel(topic, { config: { private: true, broadcast: { self: false } } });
  channel.on('broadcast', { event: 'chat' }, ({ payload }) => {
    if (payload && onChatMessage) onChatMessage({ ...payload, scope: payload.scope || scope });
  });
  await new Promise((resolve, reject) => {
    let settled = false;
    channel.subscribe(status => {
      if (status === 'SUBSCRIBED' && !settled) { settled = true; resolve(); }
      else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status) && !settled) {
        settled = true; reject(new Error(`Не удалось открыть канал чата (${status}).`));
      }
    });
  });
  chatChannels.set(topic, channel);
  return channel;
}

async function syncChatRooms(locationId) {
  const desired = new Set([
    chatTopic('global'), chatTopic('faction'),
    ...(locationId ? [chatTopic('location', locationId)] : [])
  ]);
  for (const [topic, channel] of [...chatChannels.entries()]) {
    if (!desired.has(topic)) {
      chatChannels.delete(topic);
      try { await client.removeChannel(channel); } catch (error) { console.warn('Chat channel leave failed:', error); }
    }
  }
  await subscribeChatChannel('global');
  await subscribeChatChannel('faction');
  if (locationId) await subscribeChatChannel('location', locationId);
}

export async function joinOnlineServer(serverId, player, callbacks = {}) {
  if (!client) throw new Error('Сначала подключись к Supabase.');
  await leaveOnlineServer();
  activeServerId = String(serverId);
  activePlayerId = String(player.player_id || globalThis.crypto?.randomUUID?.() || `player-${Date.now()}`);
  activeFaction = String(player.faction || 'loner');
  activeLocationId = player.location_id || null;
  onPlayersChanged = callbacks.onPlayersChanged || null;
  onChatMessage = callbacks.onChatMessage || null;
  const { error: profileError } = await client.rpc('set_online_context', {
    p_server_id: activeServerId, p_location_id: activeLocationId,
    p_area_id: player.current_area_id || null, p_player_name: String(player.player_name || 'Сталкер').slice(0, 32),
    p_faction: activeFaction
  });
  if (profileError) throw new Error(`Не удалось зарегистрировать онлайн-профиль: ${profileError.message}`);
  activeChannel = client.channel(`cordon-server-${serverId}`, {
    config: { private: true, presence: { key: activePlayerId }, broadcast: { self: false } }
  });
  activeChannel.on('presence', { event: 'sync' }, () => onPlayersChanged?.(readPresence()));
  await new Promise((resolve, reject) => {
    let settled = false;
    activeChannel.subscribe(async status => {
      if (status === 'SUBSCRIBED' && !settled) {
        settled = true;
        try {
          await activeChannel.track({ ...player, player_id: activePlayerId, joined_at: new Date().toISOString() });
          onPlayersChanged?.(readPresence());
          resolve();
        } catch (error) { reject(error); }
      } else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status) && !settled) {
        settled = true; reject(new Error(`Не удалось войти на сервер (${status}).`));
      }
    });
  });
  await syncChatRooms(activeLocationId);
  return { playerId: activePlayerId, players: readPresence() };
}

export async function updateOnlinePresence(player) {
  if (!activeChannel || !client || !activeServerId) return;
  latestPresence = { ...player, player_id: activePlayerId };
  const nextFaction = String(player.faction || activeFaction || 'loner');
  const nextLocation = player.location_id || null;
  const contextKey = [activeServerId, nextFaction, nextLocation || '', player.current_area_id || ''].join('|');
  if (contextKey !== lastContextKey) {
    activeFaction = nextFaction;
    activeLocationId = nextLocation;
    const { error } = await client.rpc('set_online_context', {
      p_server_id: activeServerId, p_location_id: activeLocationId,
      p_area_id: player.current_area_id || null,
      p_player_name: String(player.player_name || 'Сталкер').slice(0, 32), p_faction: activeFaction
    });
    if (error) console.warn('Online context update failed:', error);
    try { await syncChatRooms(activeLocationId); } catch (error) { console.warn('Chat room update failed:', error); }
    lastContextKey = contextKey;
  }
  if (presenceTimer) return;
  presenceTimer = setTimeout(async () => {
    presenceTimer = null;
    if (!activeChannel || !latestPresence) return;
    try { await activeChannel.track(latestPresence); } catch (error) { console.warn('Supabase presence update failed:', error); }
  }, 900);
}

export function validateChatText(message) {
  const text = String(message || '').trim();
  if (!text) return 'Сообщение пустое.';
  if (text.length > 240) return 'Сообщение слишком длинное: максимум 240 символов.';
  if (/(https?:\/\/|www\.|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b)/i.test(text)) return 'Ссылки и адреса электронной почты в игровом чате отключены.';
  if (/(?:\+?\d[\d ()-]{8,}\d)/.test(text)) return 'Не отправляй номера телефонов или личные контакты в игровом чате.';
  return null;
}

export async function sendOnlineChat(message, playerName = 'Сталкер', scope = 'global') {
  if (!activeServerId || !client) throw new Error('Сначала войди на сервер.');
  const validation = validateChatText(message);
  if (validation) throw new Error(validation);
  const now = Date.now();
  if (now - lastChatSentAt < 1800) throw new Error('Не отправляй сообщения слишком часто.');
  const text = String(message).trim().slice(0, 240);
  const channel = await subscribeChatChannel(scope, scope === 'location' ? activeLocationId : '');
  const payload = {
    player_id: activePlayerId, player_name: String(playerName).slice(0, 32),
    text, scope, location_id: activeLocationId, faction: activeFaction,
    sent_at: new Date().toISOString()
  };
  const { error } = await channel.send({ type: 'broadcast', event: 'chat', payload });
  if (error) throw new Error(error.message || 'Не удалось отправить сообщение.');
  lastChatSentAt = now;
  onChatMessage?.(payload);
  return payload;
}

async function callRpc(name, args) {
  if (!client) throw new Error('Сначала подключись к Supabase.');
  const { data, error } = await client.rpc(name, args);
  if (error) throw new Error(error.message || `Ошибка Supabase: ${name}`);
  return data;
}

export async function listOnlineStashes(serverId, locationId) {
  if (!serverId || !locationId) return [];
  return await callRpc('list_world_stashes', { p_server_id: serverId, p_location_id: locationId }) || [];
}

export async function createOnlineStash({ serverId, locationId, areaId, title, bagType = 'open', password = '' }) {
  const data = await callRpc('create_world_stash', {
    p_server_id: serverId, p_location_id: locationId, p_area_id: areaId || null,
    p_title: String(title || 'Рюкзак-тайник').slice(0, 36), p_bag_type: bagType,
    p_password: String(password || '')
  });
  return data;
}

export async function readOnlineStash(stashId, password = '') {
  openStashPassword = String(password || '');
  return await callRpc('read_world_stash', { p_stash_id: stashId, p_password: openStashPassword });
}

export async function mutateOnlineStash(stashId, action, itemId = '', quantity = 1, password = openStashPassword) {
  return await callRpc('mutate_world_stash', {
    p_stash_id: stashId, p_action: action, p_item_id: String(itemId || ''),
    p_quantity: Math.max(1, Math.min(20, Math.floor(Number(quantity) || 1))),
    p_password: String(password || '')
  });
}

export async function leaveOnlineServer() {
  if (presenceTimer) { clearTimeout(presenceTimer); presenceTimer = null; }
  latestPresence = null;
  if (client) {
    const channels = [...chatChannels.values()]; chatChannels.clear();
    if (activeChannel) channels.push(activeChannel);
    activeChannel = null;
    for (const channel of channels) {
      try { await client.removeChannel(channel); } catch (error) { console.warn('Online channel leave failed:', error); }
    }
  }
  activePlayerId = null; activeServerId = null; activeLocationId = null;
  lastContextKey = ''; onPlayersChanged = null; onChatMessage = null; openStashPassword = '';
}

export function getOnlinePlayerId() { return activePlayerId; }
