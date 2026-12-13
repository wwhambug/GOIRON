import assert from 'node:assert/strict';
import test from 'node:test';

import { GameEngine } from '../src/game/engine.js';
import { memoryStorage } from '../src/game/save.js';
import {
  CircularDrag,
  applyBoltTurn,
  applyHold,
  applyPull,
  applySand,
  boltsLoosened,
  canCarry,
  carryAdd,
  carrySpeedFactor,
  carryWeight,
  createCarry,
  createDropBody,
  createWorkState,
  isLoosened,
  moveWithColliders,
  stepDrop,
  workProgress,
} from '../src/fp/logic.js';

test('sand work: 약한 도구는 오래 걸리지만 개노가다로 끝까지 뜯는다', () => {
  const weakDoor = createWorkState({ partId: 'door-left', requiredPower: 3 });
  assert.equal(weakDoor.kind, 'sand');
  applySand(weakDoor, 3000, 1); // 핀셋/칫솔로 문지르기
  assert.ok(workProgress(weakDoor) < 0.3, '약한 도구는 느리다');
  const weakDone = applySand(weakDoor, 100000, 1);
  assert.equal(weakDone.done, true, '그래도 언젠간 떨어진다');
  assert.equal(isLoosened(weakDoor), true);

  const strongDoor = createWorkState({ partId: 'door-left', requiredPower: 3 });
  applySand(strongDoor, 3000, 3); // 렌치
  assert.ok(workProgress(strongDoor) > 0.5, '맞는 도구는 빠르다');
});

test('bolt work: 볼트 개수만큼 풀려야 떨어진다', () => {
  const bolts = createWorkState({ partId: 'bolt-left', requiredPower: 1 });
  assert.equal(bolts.kind, 'bolt');
  assert.equal(bolts.boltsTotal, 3);
  applyBoltTurn(bolts, Math.PI * 4, 1); // 볼트 1개 분량(2바퀴)
  assert.equal(boltsLoosened(bolts), 1);
  const done = applyBoltTurn(bolts, Math.PI * 8, 1);
  assert.equal(done.done, true);
  assert.equal(boltsLoosened(bolts), 3);
});

test('circular drag accumulates signed angle', () => {
  const drag = new CircularDrag(90);
  let total = 0;
  // 중심 둘레를 한 바퀴 도는 마우스 이동 시뮬레이션
  let px = 90;
  let py = 0;
  for (let i = 1; i <= 36; i += 1) {
    const a = (i / 36) * Math.PI * 2;
    const nx = Math.cos(a) * 90;
    const ny = Math.sin(a) * 90;
    total += drag.addMovement(nx - px, ny - py);
    px = nx;
    py = ny;
  }
  assert.ok(Math.abs(total - Math.PI * 2) < 0.35, `total=${total}`);
});

test('pull and hold work complete with enough effort', () => {
  const wiring = createWorkState({ partId: 'wiring', requiredPower: 1 });
  assert.equal(wiring.kind, 'pull');
  assert.equal(applyPull(wiring, 2000, 0, 1).done, true);

  const alternator = createWorkState({ partId: 'alternator', requiredPower: 3 });
  assert.equal(alternator.kind, 'hold');
  assert.equal(applyHold(alternator, 1, 3).done, false);
  assert.equal(applyHold(alternator, 10, 3).done, true);
});

test('drop physics: falls, bounces, rolls to rest on the floor', () => {
  const body = createDropBody({
    position: { x: 0, y: 1.2, z: 0 },
    velocity: { x: 1.4, y: 0, z: 0 },
    radius: 0.3,
  });
  let minY = Infinity;
  for (let i = 0; i < 600 && !body.resting; i += 1) {
    stepDrop(body, 1 / 60);
    minY = Math.min(minY, body.pos.y);
  }
  assert.equal(body.resting, true);
  assert.ok(body.bounces >= 1, '툭 튀어야 한다');
  assert.ok(minY >= 0.3 * 0.55 - 1e-9, '바닥 아래로 안 내려간다');
  assert.ok(body.pos.x > 0.3, '굴러서 이동했다');
  assert.equal(body.vel.x, 0);
});

test('carry: 무게 제한과 짐 속도 페널티', () => {
  const carry = createCarry(100);
  assert.equal(carryAdd(carry, { name: '배터리', weightKg: 9 }), true);
  assert.equal(carryAdd(carry, { name: '엔진 블록', weightKg: 85 }), true);
  assert.equal(carryWeight(carry), 94);
  assert.equal(canCarry(carry, 14), false);
  assert.equal(carryAdd(carry, { name: '문짝', weightKg: 14 }), false);
  assert.equal(carry.items.length, 2, '초과 시 상태 불변');
  assert.ok(carrySpeedFactor(carry) < 0.55);
  assert.equal(carrySpeedFactor(createCarry()), 1);
});

test('collision: AABB 밖으로 밀어내고 울타리 경계를 지킨다', () => {
  const bounds = { minX: -17, maxX: 17, minZ: -12, maxZ: 12 };
  const carBox = { minX: -2.2, maxX: 2.2, minZ: -1, maxZ: 1 };
  const pos = { x: 3.2, z: 0 };
  moveWithColliders(pos, { x: -1.2, z: 0 }, 0.36, [carBox], bounds);
  assert.ok(pos.x >= 2.2 + 0.36 - 1e-9, `pos.x=${pos.x}`);
  const pos2 = { x: 16.5, z: 0 };
  moveWithColliders(pos2, { x: 5, z: 0 }, 0.36, [], bounds);
  assert.ok(pos2.x <= 17 - 0.36 + 1e-9);
});

test('engine FP flow: 물리 탈거는 창고 직행이 아니고, 저울 판매/창고 보관이 따로다', () => {
  const engine = new GameEngine({ storage: memoryStorage(), seed: 7 });
  engine.spawnCar(0);
  const before = { ...engine.state.inventory };
  const detached = engine.detachPartPhysical('battery');
  assert.equal(detached.name, '배터리');
  assert.deepEqual(engine.state.inventory, before, '탈거만으로 창고에 안 들어간다');
  assert.equal(engine.detachPartPhysical('battery'), null, '중복 탈거 불가');

  const value = engine.partValue(detached);
  assert.ok(value > 0);
  const sold = engine.sellPart(detached);
  assert.equal(sold.earned, value);
  assert.equal(engine.state.money, value);

  const wiring = engine.detachPartPhysical('wiring');
  const stored = engine.storePart(wiring);
  assert.equal(stored.storedKg, wiring.weightKg);
  assert.equal(engine.state.inventory.copper, wiring.weightKg);
});

test('engine FP flow: 마지막 부품 탈거 시 완파 + 다음 차 스폰', () => {
  const engine = new GameEngine({ storage: memoryStorage(), seed: 7 });
  engine.spawnCar(0);
  const partIds = engine.currentCar.parts.map((p) => p.partId);
  for (const id of partIds) engine.detachPartPhysical(id);
  assert.equal(engine.state.carsDestroyed, 1);
  assert.ok(engine.currentCar, '다음 차가 스폰돼 있다');
  assert.ok(engine.currentCar.parts.every((p) => !p.detached));
});
