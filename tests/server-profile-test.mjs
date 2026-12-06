import assert from 'node:assert/strict';
import { findServerProfile, serverProfileStorageKey } from '../src/systems/server-profiles.js';

const north={id:'char-north',serverId:'server-north',name:'Север'};
const south={id:'char-south',serverId:'server-south',name:'Юг'};
const characters=[north,south];
assert.equal(findServerProfile(characters,'server-north','char-south','server-south'),north,'joining server north must pick its own character, not the currently active character from server south');
assert.equal(findServerProfile(characters,'server-south','char-north','server-north'),south,'joining server south must pick its own profile');
assert.equal(findServerProfile([north],'server-new','char-north','server-north'),null,'a character from an existing server must never be copied to a new server');
const legacy={id:'legacy',name:'Old save',game:{}};
assert.equal(findServerProfile([legacy],'server-old','legacy','server-old'),legacy,'a legacy save may be migrated to its last server');
assert.equal(legacy.serverId,'server-old','legacy migration must bind it to that exact server');
const foreignLegacy={id:'legacy-2',name:'Old save',game:{}};
assert.equal(findServerProfile([foreignLegacy],'server-other','legacy-2','server-old'),null,'a legacy profile must not migrate onto a different server');
assert.equal(serverProfileStorageKey('user-1','server-1'),'user-1:server-1');
assert.throws(()=>serverProfileStorageKey('','server-1'),/ID аккаунта и сервера/);
console.log('Server profile isolation tests passed.');
