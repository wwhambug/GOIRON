import assert from 'node:assert/strict';
import test from 'node:test';

import { GameEngine } from '../src/game/engine.js';
import { npcMessage, spikeWarnings } from '../src/game/npc.js';
import { memoryStorage } from '../src/game/save.js';
import { createState } from '../src/game/state.js';
import { pickNode, screenToWorld, worldToScreen } from '../src/ui/skillmap.js';
import {
  carModel,
  formatWon,
  hudModel,
  marketRows,
  nodeEffectText,
  skillmapModel,
} from '../src/ui/viewmodel.js';

test('formatWon rounds and groups', () => {
  assert.equal(formatWon(1234567.8), '1,234,568원');
  assert.equal(formatWon(0), '0원');
});

test('hudModel derives debt percent and next tool', () => {
  const engine = new GameEngine({ storage: memoryStorage() });
  engine.state.money = 60000;
  engine.state.debtRemaining = 50_000_000;
  const hud = hudModel(engine);
  assert.equal(hud.debtPaidPercent, 50);
  assert.equal(hud.nextTool.name, '핀셋', '손톱깎이 다음 도구는 핀셋');
  assert.equal(hud.nextTool.affordable, true);
});

test('marketRows expose multiplier and spike flag', () => {
  const engine = new GameEngine({ storage: memoryStorage() });
  engine.state.inventory.copper = 2;
  const rows = marketRows(engine, new Date(Date.UTC(2026, 0, 1)));
  const copper = rows.find((r) => r.id === 'copper');
  assert.equal(copper.sellable, true);
  assert.match(copper.multiplierText, /^×\d\.\d\d$/);
  assert.ok(rows.some((r) => r.rare && r.id === 'titanium'));
});

test('carModel marks hittable and too-strong parts', () => {
  const engine = new GameEngine({ storage: memoryStorage() });
  engine.spawnCar(0);
  const car = carModel(engine);
  assert.equal(car.parts.find((p) => p.partId === 'bolt-set').hittable, false, '손톱깎이는 클릭커 판정으론 약하다 (FP 절단은 느리게 가능)');
  assert.equal(car.parts.find((p) => p.partId === 'engine-block').tooStrong, true);
  assert.equal(car.progressPercent, 0);
});

test('skillmapModel labels and fog states', () => {
  const engine = new GameEngine({ storage: memoryStorage() });
  const nodes = skillmapModel(engine, 4);
  assert.equal(nodes.find((n) => n.id === 'core').state, 'unlocked');
  assert.ok(nodes.some((n) => n.state === 'fog'));
  assert.ok(nodes.some((n) => n.kind === 'bridge' && n.label.includes('융합')));
  const bridge = nodes.find((n) => n.kind === 'bridge');
  assert.ok(nodeEffectText(bridge).length > 0);
});

test('skillmap view transform round-trips and picks nodes', () => {
  const view = { scale: 7, offsetX: 360, offsetY: 260 };
  const world = { x: 12.5, y: -30 };
  assert.deepEqual(screenToWorld(worldToScreen(world, view), view), world);

  const engine = new GameEngine({ storage: memoryStorage() });
  const nodes = skillmapModel(engine, 3);
  const core = nodes.find((n) => n.id === 'core');
  assert.equal(pickNode(nodes, core.position).id, 'core');
  assert.equal(pickNode(nodes, { x: 9999, y: 9999 }), null);
});

test('npc tutorial and spike warning lines', () => {
  const state = createState(42);
  const msg = npcMessage(state, new Date(Date.UTC(2026, 0, 1)));
  assert.equal(msg.speaker, '왕고철 영감님');
  assert.ok(msg.text.length > 0);
  // spikeWarnings returns material names or empty, never throws.
  assert.ok(Array.isArray(spikeWarnings(42, new Date(Date.UTC(2026, 0, 1)))));
  state.debtRemaining = 0;
  assert.equal(npcMessage(state).kind, 'debt');
});
