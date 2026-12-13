import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createSaver, deserialize, memoryStorage, serialize } from '../src/game/save.js';
import { createState } from '../src/game/state.js';
import { GameEngine } from '../src/game/engine.js';

test('save round-trips through serialize/deserialize', () => {
  const state = createState(77);
  state.money = 123456;
  state.inventory.copper = 3.5;
  state.unlockedNodes = ['s0r1i0', 's1r1i2'];
  const loaded = deserialize(serialize(state));
  assert.equal(loaded.money, 123456);
  assert.equal(loaded.inventory.copper, 3.5);
  assert.deepEqual(loaded.unlockedNodes, ['s0r1i0', 's1r1i2']);
  assert.equal(loaded.seed, 77);
});

test('corrupt or missing saves load as null', () => {
  assert.equal(deserialize(null), null);
  assert.equal(deserialize('not json'), null);
  assert.equal(deserialize('{"version":"x"}'), null);
});

test('engine persists progress across instances via storage', () => {
  const storage = memoryStorage();
  const first = new GameEngine({ storage, seed: 3 });
  first.onPartDetached({ partId: 'wiring', material: 'copper', weightKg: 0.8, rarity: 'common' });
  first.sellAll(new Date('2026-12-13T00:00:00Z'));
  const money = first.state.money;
  assert.ok(money > 0);

  const second = new GameEngine({ storage });
  assert.equal(second.state.money, money);
  assert.equal(second.state.seed, 3);
});

test('saver clear removes the save', () => {
  const storage = memoryStorage();
  const saver = createSaver(storage);
  saver.save(createState(1));
  assert.ok(saver.load());
  saver.clear();
  assert.equal(saver.load(), null);
});
