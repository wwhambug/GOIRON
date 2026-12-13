import { test } from 'node:test';
import assert from 'node:assert/strict';

import { dailyMultiplier, pricePerKg, sellScrap, storeScrap } from '../src/game/economy.js';
import { createState } from '../src/game/state.js';
import { GameEngine } from '../src/game/engine.js';
import { memoryStorage } from '../src/game/save.js';

test('daily multiplier stays within 0.7~1.8 and is deterministic', () => {
  const date = new Date('2026-12-13T00:00:00Z');
  for (const material of ['iron', 'copper', 'aluminum', 'catalyst']) {
    const a = dailyMultiplier(42, material, date);
    const b = dailyMultiplier(42, material, date);
    assert.equal(a, b);
    assert.ok(a >= 0.7 && a <= 1.8, `${material} multiplier ${a}`);
  }
});

test('warehouse capacity limits stored scrap and reports overflow', () => {
  const state = createState(1);
  state.warehouseCapacityKg = 10;
  const first = storeScrap(state, 'iron', 8);
  assert.deepEqual(first, { storedKg: 8, overflowKg: 0 });
  const second = storeScrap(state, 'copper', 5);
  assert.equal(second.storedKg, 2);
  assert.equal(second.overflowKg, 3);
  assert.equal(state.inventory.copper, 2);
});

test('selling converts scrap to money at the daily price', () => {
  const state = createState(7);
  const date = new Date('2026-12-13T00:00:00Z');
  state.inventory.copper = 2;
  const expected = Math.floor(2 * pricePerKg(7, 'copper', date));
  const { earned, soldKg } = sellScrap(state, { date });
  assert.equal(earned, expected);
  assert.equal(soldKg, 2);
  assert.equal(state.money, expected);
  assert.equal(state.inventory.copper, 0);
});

test('engine: detach -> sell -> buy tool -> repay debt flow', () => {
  const engine = new GameEngine({ storage: memoryStorage(), seed: 99 });
  engine.onPartDetached({ partId: 'catalytic', material: 'catalyst', weightKg: 0.6, rarity: 'rare' });
  const { earned } = engine.sellAll(new Date('2026-12-13T00:00:00Z'));
  assert.ok(earned > 0);
  engine.state.money = 1_000_000;
  const bought = engine.buyNextTool();
  assert.equal(bought.ok, true);
  assert.equal(engine.state.toolId, 'tweezers', '손톱깎이 다음은 핀셋');
  assert.equal(engine.buyNextTool().ok, true);
  assert.equal(engine.state.toolId, 'wrench');
  const repaid = engine.repayDebt(100_000);
  assert.equal(repaid.ok, true);
  assert.equal(engine.state.debtRemaining, 100_000_000 - 100_000);
});

test('prestige requires full debt repayment and resets progress', () => {
  const engine = new GameEngine({ storage: memoryStorage(), seed: 5 });
  assert.equal(engine.prestige().ok, false);
  engine.state.money = 100_000_000;
  engine.repayDebt(100_000_000);
  const result = engine.prestige();
  assert.equal(result.ok, true);
  assert.equal(engine.state.prestigeCount, 1);
  assert.equal(engine.state.debtRemaining, 100_000_000);
  assert.equal(engine.state.toolId, 'nail-clipper', '프레스티지 후 손톱깎이부터');
});
