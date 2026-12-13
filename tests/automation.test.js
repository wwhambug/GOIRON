import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyOfflineEarnings,
  OFFLINE_CAP_SECONDS,
  tickAutomation,
} from '../src/game/automation.js';
import { GameEngine } from '../src/game/engine.js';
import { memoryStorage } from '../src/game/save.js';
import { createState } from '../src/game/state.js';

const stats = { autoRate: 1, priceMultiplier: 1 };

test('automation tick produces scrap into the warehouse', () => {
  const state = createState();
  const r = tickAutomation(state, stats, 10);
  assert.equal(r.producedKg, 10);
  assert.equal(r.storedKg, 10);
  assert.equal(state.inventory.iron, 7);
  assert.equal(state.inventory.copper, 1);
});

test('automation overflow auto-sells at half price', () => {
  const state = createState();
  state.warehouseCapacityKg = 5;
  const r = tickAutomation(state, stats, 10);
  assert.equal(r.storedKg, 5);
  assert.ok(r.earned > 0);
  assert.equal(state.money, r.earned);
});

test('no autoRate means no production', () => {
  const state = createState();
  assert.deepEqual(
    tickAutomation(state, { autoRate: 0, priceMultiplier: 1 }, 60),
    { producedKg: 0, storedKg: 0, earned: 0 },
  );
});

test('offline earnings are capped and efficiency-scaled', () => {
  const state = createState();
  state.warehouseCapacityKg = 1_000_000;
  const now = 1_800_000_000_000;
  state.lastSeenAt = now - 100 * 60 * 60 * 1000; // 100시간 전
  const r = applyOfflineEarnings(state, stats, now);
  assert.equal(r.creditedSeconds, OFFLINE_CAP_SECONDS * 0.5);
  assert.equal(r.producedKg, OFFLINE_CAP_SECONDS * 0.5);
  assert.equal(state.lastSeenAt, now);
});

test('offline with no lastSeenAt credits nothing', () => {
  const state = createState();
  const r = applyOfflineEarnings(state, stats, 123456);
  assert.equal(r.earned, 0);
  assert.equal(state.lastSeenAt, 123456);
});

test('engine tick and prestige sector unlock', () => {
  const engine = new GameEngine({ storage: memoryStorage() });
  engine.state.skillPoints = 10;
  engine.buyNode('s2r1i0'); // automation sector
  const before = engine.stats().autoRate;
  assert.ok(before > 0);
  const r = engine.tick(10);
  assert.ok(r.producedKg > 0);

  engine.state.debtRemaining = 0;
  const p = engine.prestige();
  assert.equal(p.ok, true);
  assert.deepEqual(p.unlockedSectors, ['factory']);
  assert.deepEqual(engine.state.unlockedSectors, ['factory']);
});
