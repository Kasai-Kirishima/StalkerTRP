import assert from 'node:assert/strict';

const listeners = {};
const root = {
  innerHTML: '',
  querySelector: () => null,
  addEventListener: (type, callback) => { listeners[type] = callback; }
};
const stubElement = () => ({
  className: '', id: '', innerHTML: '', dataset: {}, style: {},
  classList: { add(){}, remove(){}, toggle(){} },
  setAttribute(){}, appendChild(){}, remove(){},
  textContent: ''
});
globalThis.document = {
  getElementById: id => id === 'app' ? root : null,
  createElement: stubElement,
  querySelector: () => null,
  addEventListener: () => {},
  body: { classList: { toggle(){}, add(){}, remove(){} }, appendChild(){} },
  documentElement: { style: { setProperty(){} } },
  activeElement: { tagName: 'BODY' }
};
globalThis.window = { addEventListener(){}, confirm: () => true };
globalThis.localStorage = { getItem: () => null, setItem(){}, removeItem(){} };
globalThis.location = { protocol: 'file:' };
globalThis.setInterval = () => 0;
globalThis.crypto ||= { randomUUID: () => 'test-character-0001' };
globalThis.FormData = class {
  constructor(form) { this.form = form; }
  get(key) {
    const values = {
      name: 'Тестовый Сталкер', faction: 'loner', birthDate: '', height: '178',
      weight: '75', personality: 'Спокойный', biography: 'Пришёл проверить Кордон.', notes: ''
    };
    return values[key] ?? '';
  }
};

await import('../src/main.js');
const click = action => listeners.click({
  target: { closest: () => ({ disabled:false, dataset:{ action, id:'', tab:'' } }) }
});
click('play');
assert.ok(root.innerHTML.includes('Выбор персонажа'), 'Play opens character list');
click('create-character');
assert.ok(root.innerHTML.includes('id="character-form"'), 'new-character form renders');
listeners.submit({ target:{ id:'character-form' }, preventDefault(){} });
assert.ok(root.innerHTML.includes('Стартовое снаряжение'), 'valid character data opens loadout selection');
click('finish-loadout');
await new Promise(resolve => setTimeout(resolve, 20));
assert.ok(root.innerHTML.includes('location-scene-2d'), 'finishing loadout must enter the playable 2D scene');
assert.ok(root.innerHTML.includes('Тестовый Сталкер'), 'created character appears in the game');
console.log('Character creation test passed: profile -> faction -> starter loadout -> playable 2D game.');
