import assert from 'node:assert/strict';
import test from 'node:test';

import { GameEngine } from '../src/game/engine.js';
import { npcMessage, spikeWarnings } from '../src/game/npc.js';
import { memoryStorage } from '../src/game/save.js';
import { createState } from '../src/game/state.js';
import { canvasPoint, pickNode, screenToWorld, worldToScreen } from '../src/ui/skillmap.js';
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
  assert.equal(car.parts.find((p) => p.partId === 'bolt-left').hittable, false, '손톱깎이는 클릭커 판정으론 약하다 (FP 절단은 느리게 가능)');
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

test('skillmap canvasPoint: CSS 표시 크기와 내부 해상도가 달라도 좌표가 맞는다', () => {
  // 캔버스 내부 720x520, 화면 표시 828x598 (width:100%) — 예전엔 offsetX를 그대로 써서 어긋났다
  const rect = { left: 100, top: 50, width: 828, height: 598 };
  const center = canvasPoint(100 + 414, 50 + 299, rect, 720, 520);
  assert.ok(Math.abs(center.x - 360) < 0.01);
  assert.ok(Math.abs(center.y - 260) < 0.01);
  const corner = canvasPoint(100 + 828, 50 + 598, rect, 720, 520);
  assert.deepEqual(corner, { x: 720, y: 520 });
});

test('skillmap 구매: 포인트 있으면 인접 노드 구매, 없으면 adjacent 상태', () => {
  const engine = new GameEngine({ storage: memoryStorage() });
  let nodes = skillmapModel(engine, 3);
  const ring1 = nodes.filter((n) => n.ring === 1);
  assert.ok(ring1.length > 0);
  assert.ok(ring1.every((n) => n.state === 'adjacent'), '포인트 0이면 점선(adjacent)');
  assert.equal(engine.buyNode(ring1[0].id).ok, false);
  engine.state.skillPoints = 5;
  nodes = skillmapModel(engine, 3);
  const target = nodes.find((n) => n.id === ring1[0].id);
  assert.equal(target.state, 'purchasable');
  const before = engine.state.skillPoints;
  assert.equal(engine.buyNode(target.id).ok, true);
  assert.equal(engine.state.skillPoints, before - target.cost);
  nodes = skillmapModel(engine, 3);
  assert.equal(nodes.find((n) => n.id === target.id).state, 'unlocked');
  // 회수
  assert.equal(engine.respec().ok, true);
});
