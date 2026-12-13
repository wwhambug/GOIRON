import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildCar,
  hitPart,
  isCarDestroyed,
  isSpikeToday,
  rollRareCar,
  tierDef,
  unlockedTier,
} from '../src/game/cars.js';
import { GameEngine } from '../src/game/engine.js';
import { memoryStorage } from '../src/game/save.js';
import { createState } from '../src/game/state.js';

test('tier unlock needs both tool power and cars destroyed', () => {
  const state = createState();
  assert.equal(unlockedTier(state), 0);
  state.carsDestroyed = 100;
  assert.equal(unlockedTier(state), 0); // still tweezers
  state.toolId = 'wrench';
  assert.equal(unlockedTier(state), 1);
  state.toolId = 'shredder';
  assert.equal(unlockedTier(state), 4);
});

test('higher tiers scale part weight and durability', () => {
  const compact = buildCar(tierDef(0));
  const bus = buildCar(tierDef(4));
  const cDoor = compact.parts.find((p) => p.partId === 'door-left');
  const bDoor = bus.parts.find((p) => p.partId === 'door-left');
  assert.ok(bDoor.weightKg > cDoor.weightKg);
  assert.ok(bDoor.maxHp > cDoor.maxHp);
  assert.ok(bus.parts.some((p) => p.partId === 'bus-door'));
});

test('hitPart damages, detaches at zero HP, rejects weak tools', () => {
  const car = buildCar(tierDef(0));
  assert.equal(hitPart(car, 'engine-block', 1).ok, false);
  let result;
  for (let i = 0; i < 10 && !result?.detached; i++) {
    result = hitPart(car, 'bolt-left', 1);
  }
  assert.equal(result.detached, true);
  assert.equal(hitPart(car, 'bolt-left', 1).reason, 'already-detached');
});

test('destroying a car spawns the next and grants bonus points', () => {
  const engine = new GameEngine({ storage: memoryStorage() });
  engine.state.money = 10_000_000;
  engine.state.toolId = 'shredder';
  engine.spawnCar(0);
  const firstCar = engine.currentCar;
  for (const part of [...firstCar.parts]) {
    engine.hitPart(part.partId);
  }
  assert.equal(engine.state.carsDestroyed, 1);
  assert.notEqual(engine.currentCar, firstCar);
  assert.ok(engine.state.skillPoints >= 1);
  assert.equal(isCarDestroyed(firstCar), true);
});

test('rare cars only roll during spikes and are seed-deterministic', () => {
  // Find a spike date and a non-spike date for a fixed seed.
  let spikeDate = null;
  let calmDate = null;
  for (let d = 1; d <= 28 && (!spikeDate || !calmDate); d++) {
    const date = new Date(Date.UTC(2026, 0, d));
    if (isSpikeToday(42, date)) spikeDate ??= date;
    else calmDate ??= date;
  }
  assert.ok(spikeDate && calmDate);
  for (let i = 0; i < 50; i++) {
    assert.equal(rollRareCar({ seed: 42, spawnIndex: i, date: calmDate }), null);
  }
  const rolls = Array.from({ length: 200 }, (_, i) =>
    rollRareCar({ seed: 42, spawnIndex: i, date: spikeDate, rarityBonus: 0.2 }));
  const hits = rolls.filter(Boolean);
  assert.ok(hits.length > 0, 'expected some rare cars during spike');
  assert.ok(hits.every((c) => ['oldcar', 'tank'].includes(c.kind)));
  // Same inputs, same result.
  assert.deepEqual(
    rollRareCar({ seed: 42, spawnIndex: 7, date: spikeDate, rarityBonus: 0.2 }),
    rolls[7],
  );
});

test('rare car exclusive parts yield rare materials', () => {
  const engine = new GameEngine({ storage: memoryStorage() });
  engine.state.toolId = 'shredder';
  engine.currentCar = buildCar(
    { name: '탱크', weightScale: 8, durabilityScale: 12, rewardScale: 60, partIds: ['armor-left'] },
    { rareKind: 'tank' },
  );
  engine.state.warehouseCapacityKg = 100000;
  let r;
  for (let i = 0; i < 50 && !r?.detached; i++) r = engine.hitPart('armor-left');
  assert.equal(r.detached, true);
  assert.ok(engine.state.inventory.titanium > 0);
});
