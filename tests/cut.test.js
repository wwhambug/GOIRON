import assert from 'node:assert/strict';
import test from 'node:test';

import { GameEngine } from '../src/game/engine.js';
import { memoryStorage } from '../src/game/save.js';
import {
  CUT_GRID,
  LOOSE_SUPPORT_RATIO,
  analyzeSupport,
  applyCut,
  applyRip,
  bagInsert,
  bagWeight,
  canInsert,
  createBag,
  createCutState,
  createRipState,
  cutAmountForStroke,
  cutRadiusCells,
  handsNeeded,
  isOverBagMouth,
  isOverScale,
  resolveHandAction,
  ripForceNeeded,
  scratchStyle,
  supportBend,
  toggleMode,
} from '../src/fp/cut.js';
import { SHELL_PART_IDS } from '../src/shared/constants.js';

/** uv 좌표로 셀 중심을 가리킨다. */
function uvOfCell(x, y) {
  return { u: (x + 0.5) / CUT_GRID, v: 1 - (y + 0.5) / CUT_GRID };
}

/** 세로선 한 줄을 완전히 가른다. */
function cutColumn(state, x, amount = 99) {
  let result;
  for (let y = 0; y < CUT_GRID; y += 1) {
    const { u, v } = uvOfCell(x, y);
    result = applyCut(state, u, v, 0.4, amount);
  }
  return result;
}

test('cut grid: 마우스로 간 부분만 갈리고 안 간 부분은 남는다', () => {
  const state = createCutState({ partId: 'door-left', requiredPower: 3 });
  const { u, v } = uvOfCell(8, 8);
  const result = applyCut(state, u, v, 0.55, 99);
  assert.ok(result.newlyCut.length >= 1, '닿은 셀은 잘린다');
  assert.ok(result.newlyCut.length <= 9, '반경 밖까지 갈리지 않는다');
  const farIdx = 0; // 반대쪽 모서리
  assert.ok(state.integrity[farIdx] > 0, '안 간 부분은 그대로');
  assert.equal(result.shouldFall, false);
  assert.equal(result.supportRatio, 1, '앵커는 아직 전부 살아 있다');
});

test('cut grid: 손톱깎이는 아주 느리지만 언젠간 갈린다', () => {
  const clipper = cutAmountForStroke(300, 0.35, 3);
  const grinder = cutAmountForStroke(300, 8, 3);
  assert.ok(clipper > 0, '손톱깎이도 조금씩은 갈린다');
  assert.ok(grinder > clipper * 8, '그라인더가 훨씬 빠르다');
  assert.ok(cutRadiusCells(0.35) < cutRadiusCells(8), '좋은 도구가 넓게 간다');

  const state = createCutState({ partId: 'door-left', requiredPower: 3 });
  const { u, v } = uvOfCell(8, 8);
  let strokes = 0;
  while (state.integrity[8 * CUT_GRID + 8] > 0 && strokes < 500) {
    applyCut(state, u, v, cutRadiusCells(0.35), cutAmountForStroke(220, 0.35, 3));
    strokes += 1;
  }
  assert.ok(strokes > 10, `손톱깎이 개노가다 (${strokes}번 문질러야 셀 하나)`);
  assert.ok(strokes < 500, '그래도 언젠간 갈린다');
});

test('support BFS: 힌지를 끊으면 지지 없음으로 떨어진다', () => {
  const state = createCutState({ partId: 'door-left', requiredPower: 3 }); // 왼쪽 변 힌지
  // 힌지 바로 옆 세로선을 전부 가르면 본체가 앵커와 단절된다
  const result = cutColumn(state, 1);
  assert.equal(result.shouldFall, true, '지지점과 단절 → 낙하');
  assert.equal(result.supportRatio, 0);
});

test('support BFS: 단절된 덩어리는 조각으로 떨어지고 본체는 남는다', () => {
  const state = createCutState({ partId: 'door-left', requiredPower: 3 });
  // 오른쪽 끝 세로선 절단 → 오른쪽 조각이 앵커 없이 단절
  const result = cutColumn(state, 13);
  assert.equal(result.shouldFall, false, '본체는 힌지에 붙어 있다');
  assert.ok(result.chunks.length >= 1, '조각이 떨어진다');
  const chunkCells = result.chunks.reduce((sum, c) => sum + c.cells, 0);
  assert.ok(chunkCells >= 16, '오른쪽 두 줄 분량 조각');
  assert.equal(state.chunkCellCount, chunkCells);
});

test('support: 앵커를 대부분 갈면 느슨해진다 (임계 35%)', () => {
  const state = createCutState({ partId: 'bumper', requiredPower: 3 }); // 네 모서리 앵커
  // 모서리 세 곳의 앵커 셀을 갈아낸다
  for (const [cx, cy] of [[0, 0], [14, 0], [0, 14]]) {
    for (let dx = 0; dx < 2; dx += 1) {
      for (let dy = 0; dy < 2; dy += 1) {
        const { u, v } = uvOfCell(cx + dx, cy + dy);
        applyCut(state, u, v, 0.4, 99);
      }
    }
  }
  const analysis = analyzeSupport(state);
  assert.ok(analysis.supportRatio <= LOOSE_SUPPORT_RATIO, `support=${analysis.supportRatio}`);
  assert.equal(analysis.loose, true);
  assert.equal(analysis.shouldFall, false, '아직 한쪽은 붙어 있다');
});

test('rip: 지지 잔여율이 높을수록 뜯기 힘들고, 느슨하면 뜯어진다', () => {
  assert.ok(ripForceNeeded(1, 14) > ripForceNeeded(0.35, 14) * 3, '멀쩡한 부품은 사실상 못 뜯는다');
  assert.ok(ripForceNeeded(0.35, 85) > ripForceNeeded(0.35, 6), '무거울수록 힘들다');

  const rip = createRipState(0.3, 14);
  let result = applyRip(rip, 120, 0);
  assert.equal(result.done, false, '한 번 당겨선 안 뜯어진다');
  for (let i = 0; i < 40 && !result.done; i += 1) {
    result = applyRip(rip, 160, 0.1);
  }
  assert.equal(result.done, true, '양손으로 계속 당기면 뜯어진다');
});

test('hands: 무게별 손 필요량 (작은 조각도 한손/양손/못 듦, 주머니 없음)', () => {
  assert.equal(handsNeeded(0.4), 'one');
  assert.equal(handsNeeded(9), 'one'); // 배터리
  assert.equal(handsNeeded(16), 'two'); // 휠 세트
  assert.equal(handsNeeded(85), 'too-heavy'); // 엔진 블록은 잘라 나눠야
});

test('bag: 무게/부피 제한과 입구 판정 (단축키 자동 수납 없음)', () => {
  const bag = createBag();
  assert.equal(bagInsert(bag, { partId: 'battery', name: '배터리', material: 'iron', weightKg: 9 }).ok, true);
  assert.equal(bagWeight(bag), 11, '빈 가방 2kg + 배터리 9kg');

  const heavy = canInsert(bag, { partId: 'gearbox', name: '변속기', material: 'iron', weightKg: 55 });
  assert.equal(heavy.ok, false, '무게 한계 초과');
  assert.equal(heavy.reason, 'too-heavy');

  const bag2 = createBag();
  // 문짝(14kg, 납작해서 부피 큼) 3개는 부피 한계에 걸린다
  assert.equal(bagInsert(bag2, { partId: 'door-left', name: '문짝', material: 'iron', weightKg: 14 }).ok, true);
  assert.equal(bagInsert(bag2, { partId: 'door-left', name: '문짝', material: 'iron', weightKg: 14 }).ok, true);
  const third = canInsert(bag2, { partId: 'door-left', name: '문짝', material: 'iron', weightKg: 14 });
  assert.equal(third.ok, false, '납작한 판재는 부피가 먼저 찬다');
  assert.equal(third.reason, 'too-big');

  const mouth = { x: 0, y: 0.78, z: 0 };
  assert.equal(isOverBagMouth({ x: 0.2, y: 1.1, z: 0.1 }, mouth), true, '입구 위');
  assert.equal(isOverBagMouth({ x: 1.5, y: 1.1, z: 0 }, mouth), false, '입구에서 멀면 수납 안 됨');
  assert.equal(isOverBagMouth({ x: 0, y: 0.1, z: 0 }, mouth), false, '입구 아래면 안 됨');

  assert.equal(isOverScale({ x: 10.5, y: 1, z: -4 }, { x: 10.5, y: 0, z: -4 }), true);
  assert.equal(isOverScale({ x: 8, y: 1, z: -4 }, { x: 10.5, y: 0, z: -4 }), false);
});

test('engine: 시작 도구는 손톱깎이, 다중 차량 무한 입고', () => {
  const engine = new GameEngine({ storage: memoryStorage(), seed: 11 });
  assert.equal(engine.tool.id, 'nail-clipper');
  assert.ok(engine.tool.power < 1, '손톱깎이는 아주 약하다');

  const cars = [];
  for (let slot = 0; slot < 3; slot += 1) cars.push(engine.spawnCar(0, new Date(), { slot }));
  assert.equal(engine.cars.length, 3, '차 여러 대 동시 존재');

  // 두 번째 차 부품만 물리 탈거 (절단 분량 무게 반영)
  const detached = engine.detachPartPhysical('door-left', { carId: cars[1].id, weightKg: 9.8 });
  assert.equal(detached.weightKg, 9.8);
  assert.equal(cars[0].parts.find((p) => p.partId === 'door-left').detached, false, '다른 차는 멀쩡');
  assert.equal(cars[1].parts.find((p) => p.partId === 'door-left').detached, true);

  // 첫 번째 차 완파 → 같은 슬롯에 새 차 무한 입고
  for (const part of [...cars[0].parts]) {
    engine.detachPartPhysical(part.partId, { carId: cars[0].id });
  }
  assert.equal(engine.state.carsDestroyed, 1);
  assert.equal(engine.cars.length, 3, '완파돼도 차 대수 유지 (무한)');
  const replacement = engine.cars.find((c) => c.slot === 0);
  assert.ok(replacement && replacement.id !== cars[0].id, '같은 자리에 새 차');
  assert.ok(replacement.parts.every((p) => !p.detached));
});

test('mode: E 갈기/잡기 완전 분리 (겹침 없음)', () => {
  assert.equal(toggleMode('grip'), 'grind');
  assert.equal(toggleMode('grind'), 'grip');
  // 갈기 모드: 절단만, 잡기/들기/가방 불가
  assert.equal(resolveHandAction('grind', 'part'), 'cut');
  assert.equal(resolveHandAction('grind', 'drop'), 'cut'); // 떨어진/손에 든 부품 재절단
  assert.equal(resolveHandAction('grind', 'bag'), null);
  assert.equal(resolveHandAction('grind', 'npc'), null);
  // 잡기 모드: 절단 없음
  assert.equal(resolveHandAction('grip', 'part'), 'grip-part');
  assert.equal(resolveHandAction('grip', 'drop'), 'hold-drop');
  assert.equal(resolveHandAction('grip', 'bag'), 'bag');
  assert.equal(resolveHandAction('grip', null), null);
});

test('bend: 지지 약해지면 약해진 쪽으로 점진적으로 휜다', () => {
  const state = createCutState({ partId: 'door-left', requiredPower: 3 }); // 왼쪽 변 힌지
  const intact = supportBend(state);
  assert.ok(intact.angleRad < 0.05, `멀쩡하면 거의 안 휜다 (${intact.angleRad})`);
  // 힌지(왼쪽 열)를 위쪽부터 대부분 갈아낸다
  let prev = intact.angleRad;
  for (const y of [0, 3, 6, 9, 12]) {
    const { u, v } = uvOfCell(0, y);
    applyCut(state, u, v, 1.2, 99);
    const bend = supportBend(state);
    assert.ok(bend.angleRad >= prev - 1e-9, '갈수록 각도 증가');
    prev = bend.angleRad;
  }
  const bent = supportBend(state);
  assert.ok(bent.angleRad > 0.12, `느슨해지면 확실히 휜다 (${bent.angleRad})`);
  assert.ok(bent.sag > 0, '처짐 발생');
  // 무게중심은 힌지 반대쪽(오른쪽)이라 그쪽으로 처진다
  assert.ok(bent.direction.x > 0.3, `처지는 방향 x=${bent.direction.x}`);
});

test('bend: 아래쪽 지지를 갈면 아래로 처지는 방향', () => {
  const state = createCutState({ partId: 'shell-left', requiredPower: 3 }); // 아래 변 지지
  for (const x of [0, 4, 8, 12]) {
    const { u, v } = uvOfCell(x, CUT_GRID - 1);
    applyCut(state, u, v, 1.2, 99);
  }
  const bend = supportBend(state);
  assert.ok(bend.angleRad > 0.05);
  assert.ok(bend.direction.y < 0, '지지중심이 위로 올라가 무게중심이 아래쪽으로 처짐');
});

test('scratch: 깊어질수록 자국이 넓고 밝아진다', () => {
  const shallow = scratchStyle(0.1);
  const deep = scratchStyle(1);
  assert.ok(deep.widthPx > shallow.widthPx);
  assert.ok(deep.brightness > shallow.brightness);
  assert.ok(deep.sparkCount > shallow.sparkCount);
});

test('좌우 독립: 왼쪽 문짝을 갈아도 오른쪽 문짝은 멀쩡하다', () => {
  const left = createCutState({ partId: 'door-left', requiredPower: 3 });
  const right = createCutState({ partId: 'door-right', requiredPower: 3 });
  assert.notEqual(left.integrity, right.integrity);
  // 왼쪽 힌지를 전부 끊어 떨어뜨린다
  for (let y = 0; y < CUT_GRID; y += 2) {
    const { u, v } = uvOfCell(0, y);
    applyCut(left, u, v, 1.4, 99);
  }
  assert.equal(analyzeSupport(left).shouldFall, true);
  const rightAnalysis = analyzeSupport(right);
  assert.equal(rightAnalysis.supportRatio, 1);
  assert.equal(rightAnalysis.intactCells, CUT_GRID * CUT_GRID);
});

test('셸: 모든 차에 지붕/측면/전후/바닥/유리/뒷바퀴 구역이 붙는다', () => {
  const engine = new GameEngine({ storage: memoryStorage() });
  const car = engine.spawnCar(null, new Date(), { slot: 0 });
  const ids = car.parts.map((pp) => pp.partId);
  for (const id of SHELL_PART_IDS) assert.ok(ids.includes(id), `${id} 존재`);
  assert.ok(ids.includes('door-left') && ids.includes('door-right'));
  assert.equal(new Set(ids).size, ids.length, '부품 id 중복 없음');
  // 셸 구역도 절단 상태/앵커가 독립적으로 만들어진다
  for (const id of SHELL_PART_IDS) {
    const st = createCutState({ partId: id, requiredPower: 3 });
    assert.ok(st.anchorTotal > 0, `${id} 앵커`);
  }
});

test('재절단: 떨어진 무거운 부품을 갈아 조각으로 나눠 가방에 담는다', () => {
  // 60kg 엔진 조각: 못 드는 무게 → 갈기 모드로 절단해 조각 분리
  const state = createCutState({ partId: 'engine-block', requiredPower: 20 });
  state.free = true; // 바닥에 떨어진 부품 (차체 앵커 없음)
  let chunks = [];
  for (let y = 0; y < CUT_GRID; y += 1) {
    const { u, v } = uvOfCell(8, y); // 세로 절단선
    const r = applyCut(state, u, v, 0.8, 99);
    chunks = chunks.concat(r.chunks);
  }
  assert.ok(chunks.length >= 1, '조각이 분리된다');
  const chunkKg = Math.round(60 * chunks[0].fraction * 10) / 10;
  assert.ok(chunkKg < 60 && chunkKg > 0);
  const bag = createBag();
  assert.equal(bagInsert(bag, { partId: 'engine-block', name: '엔진 조각', material: 'iron', weightKg: chunkKg }).ok, true);
  assert.ok(bagWeight(bag) > 2);
});
