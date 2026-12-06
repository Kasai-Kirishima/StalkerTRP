import { ONLINE_CONFIG, isOnlineConfigured } from '../config/online-config.js';

const SUPABASE_MODULE_URL = 'https://esm.sh/@supabase/supabase-js@2.120.0';

let client = null;
let presenceChannel = null;
let chatRealtimeChannel = null;
let activePlayerId = null;
let latestPresence = null;
let presenceTimer = null;
let heartbeatTimer = null;
let onPlayersChanged = null;
let onChatMessage = null;
let activeServerId = null;
let activeFaction = 'loner';
let activeLocationId = null;
let lastContextKey = '';
let lastChatSentAt = 0;
let openStashPassword = '';

function safeSharedAsset(value) {
  const src=String(value||'').trim();
  if (src.length>400) return '';
  return src.startsWith('./assets/') || src.startsWith('assets/') || src.startsWith('/assets/') ? src : '';
}

function normalizeServer(row) {
  return {
    id: String(row.id), name: String(row.name || 'Без названия'),
    region: String(row.region || 'EU'), maxPlayers: Number(row.max_players || 16),
    createdAt: row.created_at || null, ownerName: String(row.owner_name || 'Сталкер'),
    onlinePlayers: Number(row.online_players ?? row.onlinePlayers ?? 0)
  };
}

function normalizeChatMessage(row) {
  return {
    id: String(row.id || `${row.user_id || row.player_id || 'chat'}-${row.created_at || row.sent_at || Date.now()}`),
    player_id: String(row.user_id || row.player_id || ''),
    player_name: String(row.player_name || 'Сталкер'),
    text: String(row.body || row.text || ''),
    scope: String(row.scope || 'global'),
    location_id: row.location_id || null,
    faction: row.faction || 'loner',
    sent_at: row.created_at || row.sent_at || new Date().toISOString()
  };
}

function mapSupabaseError(error, action = 'Supabase') {
  const message = String(error?.message || error || 'Неизвестная ошибка');
  if (/relation .* does not exist|could not find the table/i.test(message)) {
    return `Таблицы онлайн-режима не найдены. Сначала выполни файл supabase/schema.sql в SQL Editor. Подробности: ${message}`;
  }
  if (/anonymous|anonymous sign-in|anonymous provider/i.test(message)) {
    return `Включи Anonymous Sign-Ins в Authentication → Sign In / Providers. Подробности: ${message}`;
  }
  if (/row-level security|permission denied|not allowed|unauthorized/i.test(message)) {
    return `Supabase отклонил действие. Проверь, что весь supabase/schema.sql выполнен без ошибок и включён Anonymous Sign-In. Подробности: ${message}`;
  }
  return `${action}: ${message}`;
}

export function validateSupabaseConfig(url, anonKey) {
  let parsed;
  try { parsed = new URL(String(url || '').trim()); } catch { return 'Укажи корректный URL проекта Supabase.'; }
  if (!['https:', 'http:'].includes(parsed.protocol) || !parsed.hostname) return 'URL Supabase должен начинаться с https://.';
  if (!String(anonKey || '').trim()) return 'Вставь публичный publishable key (или старый anon key) проекта Supabase.';
  const key = String(anonKey).trim();
  if (key.length < 20 || /^sb_secret_/i.test(key) || /service_role/i.test(key)) return 'Нужен публичный publishable/anon key. Secret или service_role ключ в браузере использовать нельзя.';
  // Legacy JWT keys can be inspected locally so a copied service_role JWT is rejected too.
  const jwtParts = key.split('.');
  if (jwtParts.length === 3) {
    try {
      const payloadPart = jwtParts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = payloadPart.padEnd(Math.ceil(payloadPart.length / 4) * 4, '=');
      const decoded = typeof atob === 'function' ? atob(padded) : '';
      const payload = decoded ? JSON.parse(decoded) : null;
      if (payload?.role === 'service_role') return 'Ты вставил секретный service_role key. Он не должен попадать в браузер. Возьми публичный anon/publishable key.';
    } catch { /* A non-JWT public key is handled by Supabase itself. */ }
  }
  return null;
}

export async function connectSupabase(url, anonKey) {
  const invalid = validateSupabaseConfig(url, anonKey);
  if (invalid) throw new Error(invalid);
  await leaveOnlineServer();
  const { createClient } = await import(SUPABASE_MODULE_URL);
  const nextClient = createClient(String(url).trim().replace(/\/$/, ''), String(anonKey).trim(), {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    realtime: { params: { eventsPerSecond: 8 } }
  });
  const { data: sessionData, error: sessionError } = await nextClient.auth.getSession();
  if (sessionError) throw new Error(mapSupabaseError(sessionError, 'Ошибка авторизации'));
  if (!sessionData?.session) {
    const { error: authError } = await nextClient.auth.signInAnonymously();
    if (authError) throw new Error(mapSupabaseError(authError, 'Не удалось войти анонимно'));
  }
  client = nextClient;
  try {
    return await refreshOnlineServers();
  } catch (error) {
    client = null;
    try { await nextClient.auth.signOut({ scope: 'local' }); } catch { /* Ignore cleanup errors. */ }
    throw new Error(mapSupabaseError(error, 'Supabase подключился, но список серверов недоступен'));
  }
}

export function isSupabaseConnected() { return !!client; }

export function isDefaultOnlineConfigured() { return isOnlineConfigured(); }

export async function connectConfiguredSupabase() {
  if (!isOnlineConfigured()) {
    throw new Error('Общий онлайн-сервер пока не настроен в этой сборке. Обнови игру до последней версии.');
  }
  return connectSupabase(ONLINE_CONFIG.projectUrl, ONLINE_CONFIG.publishableKey);
}


export async function refreshOnlineServers() {
  if (!client) throw new Error('Сначала подключись к Supabase.');
  const { data, error } = await client.rpc('list_game_servers');
  if (error) throw new Error(mapSupabaseError(error, 'Не удалось загрузить серверы'));
  return (data || []).map(normalizeServer);
}

export async function createOnlineServer({ name, region = 'EU', maxPlayers = 16, ownerName = 'Сталкер' }) {
  if (!client) throw new Error('Сначала подключись к Supabase.');
  const cleanName = String(name || '').trim().replace(/[<>]/g, '').slice(0, 28);
  if (cleanName.length < 3) throw new Error('Название сервера должно содержать минимум 3 символа.');
  const safeMax = Math.max(2, Math.min(16, Number(maxPlayers) || 16));
  const { data: userData, error: userError } = await client.auth.getUser();
  if (userError || !userData?.user?.id) throw new Error(mapSupabaseError(userError || 'Нет анонимной сессии', 'Не удалось определить игрока'));
  const { data, error } = await client.from('game_servers').insert({
    name: cleanName, region: String(region || 'EU').slice(0, 12), max_players: safeMax,
    owner_name: String(ownerName || 'Сталкер').replace(/[<>]/g, '').slice(0, 32), owner_id: userData.user.id
  }).select('id,name,region,max_players,created_at,owner_name').single();
  if (error) throw new Error(mapSupabaseError(error, 'Не удалось создать сервер'));
  return normalizeServer(data);
}

function readPresence() {
  if (!presenceChannel) return [];
  const players = [];
  for (const [key, entries] of Object.entries(presenceChannel.presenceState() || {})) {
    const latest = Array.isArray(entries) && entries.length ? entries[entries.length - 1] : null;
    if (latest) players.push({ ...latest, playerId: String(latest.player_id || key) });
  }
  return players;
}

function subscribeChannel(channel, label) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timeout = setTimeout(() => {
      if (!settled) { settled = true; reject(new Error(`Тайм-аут подключения: ${label}.`)); }
    }, 15000);
    channel.subscribe(status => {
      if (status === 'SUBSCRIBED' && !settled) {
        settled = true; clearTimeout(timeout); resolve();
      } else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status) && !settled) {
        settled = true; clearTimeout(timeout); reject(new Error(`Не удалось подключиться: ${label} (${status}).`));
      }
    });
  });
}

async function loadRecentOnlineChat() {
  if (!client || !activeServerId) return [];
  const { data, error } = await client.from('game_chat_messages')
    .select('id,user_id,player_name,faction,scope,location_id,body,created_at')
    .eq('server_id', activeServerId).order('created_at', { ascending: false }).limit(100);
  if (error) throw new Error(mapSupabaseError(error, 'Не удалось загрузить историю чата'));
  return (data || []).map(normalizeChatMessage).reverse();
}

export async function joinOnlineServer(serverId, player, callbacks = {}) {
  if (!client) throw new Error('Сначала подключись к Supabase.');
  await leaveOnlineServer();
  try {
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
    if (profileError) throw new Error(mapSupabaseError(profileError, 'Не удалось зарегистрировать онлайн-профиль'));

    presenceChannel = client.channel(`cordon-server-${activeServerId}`, {
      config: { private: true, presence: { key: activePlayerId } }
    });
    presenceChannel.on('presence', { event: 'sync' }, () => onPlayersChanged?.(readPresence()));
    await subscribeChannel(presenceChannel, 'список игроков');
    await presenceChannel.track({ ...player, player_id: activePlayerId, joined_at: new Date().toISOString() });
    onPlayersChanged?.(readPresence());

    if (heartbeatTimer) clearInterval(heartbeatTimer);
    heartbeatTimer = setInterval(async () => {
      if (!client || !activeServerId) return;
      try {
        const { error } = await client.rpc('heartbeat_online_profile', { p_server_id: activeServerId });
        if (error) console.warn('Online heartbeat failed:', mapSupabaseError(error));
      } catch (error) { console.warn('Online heartbeat failed:', mapSupabaseError(error)); }
    }, 30000);

    chatRealtimeChannel = client.channel(`cordon-chat-db-${activeServerId}`);
    chatRealtimeChannel.on('postgres_changes', {
      event: 'INSERT', schema: 'public', table: 'game_chat_messages', filter: `server_id=eq.${activeServerId}`
    }, payload => {
      if (payload?.new && onChatMessage) onChatMessage(normalizeChatMessage(payload.new));
    });
    await subscribeChannel(chatRealtimeChannel, 'чат сервера');
    lastContextKey = [activeServerId, activeFaction, activeLocationId || '', player.current_area_id || ''].join('|');
    const chat = await loadRecentOnlineChat();
    return { playerId: activePlayerId, players: readPresence(), chat };
  } catch (error) {
    await leaveOnlineServer();
    throw error;
  }
}

export async function updateOnlinePresence(player) {
  if (!presenceChannel || !client || !activeServerId) return;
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
    if (error) console.warn('Online context update failed:', mapSupabaseError(error));
    lastContextKey = contextKey;
  }
  if (presenceTimer) return;
  presenceTimer = setTimeout(async () => {
    presenceTimer = null;
    if (!presenceChannel || !latestPresence) return;
    try { await presenceChannel.track(latestPresence); }
    catch (error) { console.warn('Supabase presence update failed:', mapSupabaseError(error)); }
  }, 850);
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
  if (now - lastChatSentAt < 1600) throw new Error('Не отправляй сообщения слишком часто.');
  const safeScope = ['global', 'faction', 'location'].includes(scope) ? scope : 'global';
  const text = String(message).trim().slice(0, 240);
  const { data, error } = await client.rpc('send_game_chat', {
    p_scope: safeScope, p_text: text, p_player_name: String(playerName || 'Сталкер').replace(/[<>]/g, '').slice(0, 32)
  });
  if (error) throw new Error(mapSupabaseError(error, 'Не удалось отправить сообщение'));
  lastChatSentAt = now;
  const payload = normalizeChatMessage(data || { player_name: playerName, body: text, scope: safeScope, location_id: activeLocationId, faction: activeFaction });
  onChatMessage?.(payload);
  return payload;
}

async function callRpc(name, args) {
  if (!client) throw new Error('Сначала подключись к Supabase.');
  const { data, error } = await client.rpc(name, args);
  if (error) throw new Error(mapSupabaseError(error, `Ошибка Supabase: ${name}`));
  return data;
}

export async function listOnlineStashes(serverId, locationId) {
  if (!serverId || !locationId) return [];
  return await callRpc('list_world_stashes', { p_server_id: serverId, p_location_id: locationId }) || [];
}

export async function createOnlineStash({ serverId, locationId, areaId, title, bagType = 'open', password = '' }) {
  return await callRpc('create_world_stash', {
    p_server_id: serverId, p_location_id: locationId, p_area_id: areaId || null,
    p_title: String(title || 'Рюкзак-тайник').slice(0, 36), p_bag_type: bagType,
    p_password: String(password || '')
  });
}

export async function readOnlineStash(stashId, password = '') {
  openStashPassword = String(password || '');
  return await callRpc('read_world_stash', { p_stash_id: stashId, p_password: openStashPassword });
}

export async function mutateOnlineStash(stashId, action, itemId = '', quantity = 1, password = openStashPassword) {
  return await callRpc('mutate_world_stash', {
    p_stash_id: stashId, p_action: action, p_item_id: String(itemId || ''),
    p_quantity: Math.max(1, Math.min(20, Math.floor(Number(quantity) || 1))), p_password: String(password || '')
  });
}


// Private per-player save. Other players never receive inventory, biography or quest state.
export async function loadOnlineCharacterSave(serverId) {
  if (!client) throw new Error('Сначала подключись к Supabase.');
  const { data:userData, error:userError } = await client.auth.getUser();
  if (userError || !userData?.user?.id) throw new Error(mapSupabaseError(userError || 'Нет активной сессии', 'Не удалось определить владельца профиля'));
  const { data, error } = await client.from('player_game_saves')
    .select('character_id,character_data,game_state,updated_at')
    .eq('user_id', userData.user.id)
    .eq('server_id', String(serverId)).maybeSingle();
  if (error) throw new Error(mapSupabaseError(error, 'Не удалось загрузить профиль этого сервера'));
  if (data && String(data.character_data?.serverId || serverId) !== String(serverId)) {
    throw new Error('Облачный профиль привязан к другому серверу.');
  }
  return data || null;
}

export async function saveOnlineCharacter(serverId, character, gameState) {
  if (!client) throw new Error('Сначала подключись к Supabase.');
  if (!activeServerId || String(serverId) !== activeServerId) {
    throw new Error('Сначала войди на этот сервер.');
  }
  if (!character?.id || !character?.name || !gameState || typeof gameState !== 'object') {
    throw new Error('Сохранение персонажа неполное.');
  }
  if (String(character.serverId || '') !== String(serverId)) {
    throw new Error('Нельзя сохранить профиль персонажа на чужой сервер. Создай отдельный профиль для этого сервера.');
  }
  const { data: userData, error: userError } = await client.auth.getUser();
  if (userError || !userData?.user?.id) {
    throw new Error(mapSupabaseError(userError || 'Нет сессии', 'Не удалось сохранить персонажа'));
  }
  const characterData = {
    id: String(character.id).slice(0,64),
    serverId: String(serverId),
    serverName: String(character.serverName || '').replace(/[<>]/g,'').slice(0,28),
    name: String(character.name).replace(/[<>]/g,'').slice(0,32),
    faction: String(character.faction || 'loner'),
    rank: String(character.rank || 'Новичок').slice(0,32),
    avatar: safeSharedAsset(character.avatar),
    appearance: safeSharedAsset(character.appearance),
    spawnName: String(character.spawnName || 'Кордон').slice(0,80),
    stats: character.stats && typeof character.stats === 'object' ? character.stats : {},
    money: Number(character.money || 0)
  };
  const { error } = await client.from('player_game_saves').upsert({
    user_id: userData.user.id,
    server_id: activeServerId,
    character_id: characterData.id,
    character_data: characterData,
    game_state: gameState,
    updated_at: new Date().toISOString()
  }, { onConflict:'user_id,server_id' });
  if (error) throw new Error(mapSupabaseError(error, 'Не удалось сохранить игру в облаке'));
  return { saved:true, updatedAt:new Date().toISOString() };
}

export async function leaveOnlineServer() {
  if (presenceTimer) { clearTimeout(presenceTimer); presenceTimer = null; }
  if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
  if (client && activeServerId) {
    try {
      const { error } = await client.rpc('leave_online_server');
      if (error) console.warn('Online leave profile update failed:', mapSupabaseError(error));
    } catch (error) { console.warn('Online leave profile update failed:', mapSupabaseError(error)); }
  }
  latestPresence = null;
  const channels = [chatRealtimeChannel, presenceChannel].filter(Boolean);
  chatRealtimeChannel = null; presenceChannel = null;
  if (client) {
    for (const channel of channels) {
      try { await client.removeChannel(channel); } catch (error) { console.warn('Online channel leave failed:', error); }
    }
  }
  activePlayerId = null; activeServerId = null; activeLocationId = null;
  lastContextKey = ''; onPlayersChanged = null; onChatMessage = null; openStashPassword = '';
}

export async function disconnectSupabase() {
  await leaveOnlineServer();
  if (client) {
    const oldClient = client;
    client = null;
    try { await oldClient.auth.signOut({ scope: 'local' }); } catch { /* Local cleanup only. */ }
  }
}

export function getOnlinePlayerId() { return activePlayerId; }
