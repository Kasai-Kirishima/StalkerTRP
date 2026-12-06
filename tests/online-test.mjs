import assert from 'node:assert/strict';
import fs from 'node:fs';
import { validateSupabaseConfig, validateChatText, isDefaultOnlineConfigured } from '../src/systems/online.js';
import { ONLINE_CONFIG } from '../src/config/online-config.js';
import { renderOnline } from '../src/ui/views.js';

assert.equal(validateSupabaseConfig('https://example.supabase.co', 'sb_publishable_123456789012345678901234'), null,
  'a public Supabase publishable key should be accepted');
assert.equal(validateSupabaseConfig('https://example.supabase.co', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.signature'), null,
  'the legacy public anon JWT should be accepted');
assert.match(validateSupabaseConfig('https://example.supabase.co', 'sb_secret_123456789012345678901234'), /секретный|Secret|secret/i,
  'a Supabase secret key must be rejected in the browser');
const serviceRolePayload = Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url');
assert.match(validateSupabaseConfig('https://example.supabase.co', `eyJhbGciOiJIUzI1NiJ9.${serviceRolePayload}.signature`), /service_role/i,
  'a legacy service_role JWT must be rejected in the browser');
assert.ok(validateSupabaseConfig('not-a-url', 'sb_publishable_123456789012345678901234'));
assert.ok(validateSupabaseConfig('https://example.supabase.co', ''));
assert.equal(validateChatText('Всем привет, я на ферме.'), null);
assert.match(validateChatText('Напиши мне на name@example.com'), /электронной почты/i);
assert.match(validateChatText('Смотри https://example.com'), /Ссылки/i);
assert.match(validateChatText(''), /пустое/i);
assert.match(validateChatText('x'.repeat(241)), /240 символов/i);

const sql = fs.readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
for (const required of [
  'public.game_servers', 'public.online_profiles', 'public.game_chat_messages', 'public.player_game_saves',
  'public.set_online_context', 'public.send_game_chat', 'public.list_game_servers',
  'public.heartbeat_online_profile', 'public.leave_online_server',
  'Cordon players can receive server presence', 'Cordon players can publish server presence',
  'Players read their own game save', 'Players create their own game save while joined',
  'Players update their own game save while joined',
  'Players read chat visible to their profile', 'alter publication supabase_realtime add table public.game_chat_messages'
]) assert.ok(sql.includes(required), `Supabase schema must include ${required}`);
assert.match(sql, /enable row level security/i, 'all online tables must use RLS');
assert.match(sql, /character_data->>'serverId' = server_id::text/i, 'cloud player save rows must carry the same server ID as their profile key');
assert.doesNotMatch(sql, /sb_secret_[A-Za-z0-9]{12,}/i, 'the schema must not contain an actual secret-key value');
assert.doesNotMatch(sql, /alter\s+table\s+realtime\.messages\s+enable\s+row\s+level\s+security/i, 'the project schema must not try to alter Supabase-owned realtime.messages');
assert.match(sql, /No direct stash table access/, 'stash table access must stay denied outside the checked RPCs');
for (const migration of [
  '20261206152917_online_liveness_capacity_and_secure_search_path.sql',
  '20261206153206_chat_profile_identity_and_spoofing_guard.sql',
  '20261206154128_online_stash_deny_direct_access_and_fk_indexes.sql',
  '20261206185607_private_player_character_and_game_saves.sql',
  '20261206190023_sync_room_owner_name_from_character.sql',
  '20261206190401_tighten_player_save_table_grants.sql',
  '20261206195422_server_scoped_player_profiles.sql'
]) assert.ok(fs.existsSync(new URL(`../supabase/migrations/${migration}`, import.meta.url)), `deployed migration must be included: ${migration}`);

const main = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const views = fs.readFileSync(new URL('../src/ui/views.js', import.meta.url), 'utf8');
assert.match(main, /disconnectSupabase/, 'the game must fully disconnect from Supabase');
assert.doesNotMatch(main, /scene_x:|scene_y:|scenePosition/, 'local scene coordinates must not be published; self is hidden from the local scene');
assert.match(main, /joined\.chat/, 'the game must load persistent chat history on join');
assert.match(views, /scene-actor-online/, 'online players must appear in the 2D scene');
assert.match(views, /постоянный радиоэфир/i, 'the online screen must describe persistent radio chat');
console.log('Supabase online tests passed.');

assert.equal(isDefaultOnlineConfigured(), true, 'the shared Supabase project must be configured in the release build');
assert.equal(ONLINE_CONFIG.projectUrl, 'https://upukrvyqihgefjzipvnj.supabase.co');
assert.match(ONLINE_CONFIG.publishableKey, /^sb_publishable_/);
assert.doesNotMatch(ONLINE_CONFIG.publishableKey, /secret|service_role/i);
const onlineMarkup = renderOnline({ online: { configured:true, connected:false, connecting:false, servers:[], players:[], chat:[], error:'', status:'' } });
assert.ok(!onlineMarkup.includes('supabase-url') && !onlineMarkup.includes('supabase-anon-key'), 'players must not be asked to enter Supabase URL or key');
assert.ok(onlineMarkup.includes('Игроку не нужно вводить адреса или ключи'), 'online screen must explain automatic shared-backend connection');
assert.ok(onlineMarkup.includes('АВТОПОДКЛЮЧЕНИЕ'), 'online screen must show that the shared project is preconfigured');
const mainWithoutPlayerConfig = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
assert.ok(!mainWithoutPlayerConfig.includes('state.settings.supabaseUrl='), "the player local save must not store project URLs");
assert.ok(!mainWithoutPlayerConfig.includes('state.settings.supabaseAnonKey='), "the player local save must not store API keys");
assert.match(mainWithoutPlayerConfig, /await enterOnlineServer\(server\)/, 'new server owner should enter the server-specific character flow automatically');
const createFormHandler = mainWithoutPlayerConfig.match(/if \(event\.target\.id==='online-create-form'\)[\s\S]*?(?=\n  if \()/)?.[0] || '';
assert.match(createFormHandler, /enterOnlineServer\(server\)/, 'the actual create form submission must enter the character-creation/game flow');
assert.match(mainWithoutPlayerConfig, /startOnlineServerRefresh/, 'the lobby should refresh online room counts automatically');
const onlineModule = fs.readFileSync(new URL('../src/systems/online.js', import.meta.url), 'utf8');
assert.match(onlineModule, /heartbeat_online_profile/, 'online profiles must be kept fresh');
assert.match(onlineModule, /@supabase\/supabase-js@2\.120\.0/, 'the Supabase client import must be pinned to an exact version');
assert.match(onlineModule, /rpc\('list_game_servers'\)/, 'the server list must include live population counts');
assert.match(onlineModule, /rpc\('leave_online_server'\)/, 'leaving must immediately release the room slot');
assert.match(onlineModule, /export async function loadOnlineCharacterSave/, 'the server must restore a character save for the signed-in player');
assert.match(onlineModule, /export async function saveOnlineCharacter/, 'the current character and game state must be backed up to Supabase');
assert.match(onlineModule, /\.eq\('user_id', userData\.user\.id\)[\s\S]*\.eq\('server_id', String\(serverId\)\)/, 'profile lookup must be scoped to both authenticated player and selected server');
assert.match(onlineModule, /character\.serverId/, 'saves must reject characters that belong to a different server');
assert.match(mainWithoutPlayerConfig, /async function enterOnlineServer\(server\)/, 'joining a room must route the player into character creation or the game scene');
assert.match(mainWithoutPlayerConfig, /findServerProfile\(state\.characters,server\.id/, 'server joins must locate a character profile scoped to that server');
assert.match(mainWithoutPlayerConfig, /Для сервера .* нужен отдельный персонаж/, 'a server without a saved profile must prompt for a separate character');
assert.match(mainWithoutPlayerConfig, /serverId:String\(state\.online\.pendingServer\.id\)/, 'new online characters must be bound to the pending server');
assert.match(mainWithoutPlayerConfig, /state\.screen='game'/, 'joining with a prepared character must open the game, not strand the player in chat');
assert.match(mainWithoutPlayerConfig, /state\.online\.pendingServer=server/, 'a player without a character must be routed through character creation before entering the server');
assert.match(mainWithoutPlayerConfig, /const pendingServer=state\.online\?\.pendingServer/, 'finishing character creation/loadout must resume the pending server join');
assert.match(mainWithoutPlayerConfig, /await joinGameServer\(pendingServer,character\)/, 'completing a starter loadout must join with the new profile bound to the pending server');
assert.match(sql, /update public\.game_servers[\s\S]*set owner_name=v_clean_name[\s\S]*owner_id=auth\.uid\(\)/i, 'server list should show the actual character name after creation');
const joinedMarkup = renderOnline({ online:{configured:true,connected:true,currentServer:{id:'room',name:'Комната'},players:[],chat:[],servers:[],status:'',error:''}, characters:[], activeCharacterId:null });
assert.match(joinedMarkup,/online-start-game/,'joined lobby must expose an explicit action to create/select a character and enter the Zone');
console.log('No-player-configuration and multiplayer game-flow tests passed.');
