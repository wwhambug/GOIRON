/**
 * 실제 절단 + 지지 물리 + 양손 + 가방 순수 로직 (Three/DOM 없음, 단위 테스트용).
 *
 * 절단 하이브리드 (찰떡 합의):
 *  - 시각: Canvas alphaMap에 레이캐스트 uv 궤적을 지워 구멍을 낸다 (app 담당)
 *  - 물리 판정: 부품마다 16×16 UV 셀 그리드. 마우스로 간 셀만 깎인다.
 *    앵커(차체 연결 셀)와 BFS로 단절된 덩어리는 떨어지고,
 *    지지 잔여율(메인 덩어리에 남은 앵커 비율)이 임계 이하로 느슨해지면
 *    부품이 처지며, 양손으로 잡고 당기면 뜯어낼 수 있다.
 */

export const CUT_GRID = 16;
export const LOOSE_SUPPORT_RATIO = 0.35; // 이 이하로 느슨해진다
export const CHUNK_MIN_CELLS = 6; // 단절 덩어리가 이만큼이면 조각으로 떨어진다
export const CONSUMED_RATIO = 0.05; // 남은 셀이 이 이하이면 부품 소진

/* ------------------------------------------------------------------ */
/* 앵커 패턴 (부품이 차체에 붙어 있는 셀)                              */
/* 셀 좌표: x=0..15 (u), y=0..15 (v=1 쪽이 y=0)                        */
/* ------------------------------------------------------------------ */

function edgeCells(edge) {
  const cells = [];
  for (let i = 0; i < CUT_GRID; i += 1) {
    if (edge === 'left') cells.push([0, i]);
    else if (edge === 'right') cells.push([CUT_GRID - 1, i]);
    else if (edge === 'top') cells.push([i, 0]);
    else cells.push([i, CUT_GRID - 1]);
  }
  return cells;
}

function cornerCells(size = 2) {
  const cells = [];
  for (const cx of [0, CUT_GRID - size]) {
    for (const cy of [0, CUT_GRID - size]) {
      for (let dx = 0; dx < size; dx += 1) {
        for (let dy = 0; dy < size; dy += 1) cells.push([cx + dx, cy + dy]);
      }
    }
  }
  return cells;
}

function boltCells() {
  // 네 모서리 + 변 중간 볼트
  const pts = [
    [1, 1], [14, 1], [1, 14], [14, 14],
    [7, 1], [8, 1], [7, 14], [8, 14], [1, 7], [1, 8], [14, 7], [14, 8],
  ];
  return pts;
}

function centerMountCells() {
  const cells = [];
  for (let x = 6; x <= 9; x += 1) {
    for (let y = 6; y <= 9; y += 1) cells.push([x, y]);
  }
  return cells;
}

/** 부품별 앵커 셀 목록. 힌지/마운트/볼트 위치를 흉내낸다. */
export function anchorsForPart(partId) {
  if (partId === 'shell-left' || partId === 'shell-right') return edgeCells('bottom');
  const base = partId.replace(/-(left|right)$/, '');
  switch (base) {
    case 'door':
    case 'bus-door':
    case 'armor':
      return edgeCells('left'); // 경첩 쪽 변 전체
    case 'hood':
    case 'sunroof':
    case 'aircon-unit':
    case 'shell-roof':
      return edgeCells('top');
    case 'bumper':
    case 'chrome-trim':
    case 'glass-front':
    case 'glass-rear':
      return cornerCells(2);
    case 'wheel':
    case 'wheel-rear':
    case 'bolt':
    case 'turbo':
    case 'catalytic':
    case 'alternator':
      return centerMountCells();
    case 'glass':
      return edgeCells('bottom');
    case 'engine-block':
    case 'gearbox':
    case 'v8-engine':
    case 'cannon':
    case 'chassis':
    case 'shell-front':
    case 'shell-rear':
    case 'shell-floor':
    case 'interior':
      return [...edgeCells('bottom'), ...cornerCells(2)];
    default:
      return boltCells();
  }
}

/* ------------------------------------------------------------------ */
/* 절단 그리드                                                         */
/* ------------------------------------------------------------------ */

/**
 * 부품 하나의 절단 상태.
 * integrity: 셀마다 남은 두께 (0이면 잘려 나감). cellHp가 클수록 오래 간다.
 */
export function createCutState(part) {
  const requiredPower = Math.max(0.35, part.requiredPower ?? 1);
  const anchors = anchorsForPart(part.partId);
  const anchorMask = new Uint8Array(CUT_GRID * CUT_GRID);
  for (const [x, y] of anchors) anchorMask[y * CUT_GRID + x] = 1;
  return {
    partId: part.partId,
    requiredPower,
    // 셀 하나를 완전히 가르는 데 필요한 절단량. 단단한 부품일수록 크다.
    cellHp: 0.55 + requiredPower * 0.32,
    integrity: new Float32Array(CUT_GRID * CUT_GRID).fill(0.55 + requiredPower * 0.32),
    anchorMask,
    anchorTotal: anchors.length,
    cutCellCount: 0,
    chunkCellCount: 0, // 조각으로 떨어져 나간 셀 누적
  };
}

export function cellIndex(u, v) {
  const x = Math.max(0, Math.min(CUT_GRID - 1, Math.floor(u * CUT_GRID)));
  const y = Math.max(0, Math.min(CUT_GRID - 1, Math.floor((1 - v) * CUT_GRID)));
  return { x, y, idx: y * CUT_GRID + x };
}

function intactComponents(state) {
  const seen = new Uint8Array(CUT_GRID * CUT_GRID);
  const components = [];
  for (let start = 0; start < CUT_GRID * CUT_GRID; start += 1) {
    if (seen[start] || state.integrity[start] <= 0) continue;
    const cells = [];
    let anchors = 0;
    const queue = [start];
    seen[start] = 1;
    while (queue.length) {
      const idx = queue.pop();
      cells.push(idx);
      if (state.anchorMask[idx]) anchors += 1;
      const x = idx % CUT_GRID;
      const y = Math.floor(idx / CUT_GRID);
      const neighbors = [
        x > 0 ? idx - 1 : -1,
        x < CUT_GRID - 1 ? idx + 1 : -1,
        y > 0 ? idx - CUT_GRID : -1,
        y < CUT_GRID - 1 ? idx + CUT_GRID : -1,
      ];
      for (const n of neighbors) {
        if (n >= 0 && !seen[n] && state.integrity[n] > 0) {
          seen[n] = 1;
          queue.push(n);
        }
      }
    }
    components.push({ cells, anchors });
  }
  return components;
}

/**
 * 지지 분석 (BFS).
 *  - main: 가장 큰 덩어리 (부품 본체로 취급)
 *  - supportRatio: 본체에 남아 있는 앵커 / 전체 앵커
 *  - loose: supportRatio <= 0.35 (처지고 양손 뜯기 가능)
 *  - shouldFall: 본체에 앵커가 하나도 없음 (지지 없음 → 낙하)
 *  - chunks: 앵커 없이 단절된 덩어리들 (조각으로 떨어짐)
 */
export function analyzeSupport(state) {
  const components = intactComponents(state);
  const intactCells = components.reduce((sum, c) => sum + c.cells.length, 0);
  const main = components.reduce(
    (best, c) => (!best || c.cells.length > best.cells.length ? c : best),
    null,
  );
  const supportRatio = main ? main.anchors / state.anchorTotal : 0;
  // free(떨어진 부품 재절단): 차체 앵커가 없으므로 본체에서 분리된
  // 덩어리는 전부 조각으로 떨어진다.
  const chunks = components.filter(
    (c) => c !== main && (state.free || c.anchors === 0) && c.cells.length >= CHUNK_MIN_CELLS,
  );
  return {
    intactCells,
    mainCells: main ? main.cells.length : 0,
    mainAnchors: main ? main.anchors : 0,
    supportRatio: state.free ? 1 : supportRatio,
    loose: !state.free && intactCells > 0 && supportRatio <= LOOSE_SUPPORT_RATIO,
    shouldFall: !state.free && intactCells > 0 && (!main || main.anchors === 0),
    consumed: intactCells <= CUT_GRID * CUT_GRID * CONSUMED_RATIO,
    chunks,
  };
}

/**
 * uv 지점을 중심으로 반경(radiusCells) 안의 셀만 깎는다.
 * 안 간 부분은 그대로 남는다. amount는 절단량 (도구 힘/이동 거리로 app이 계산).
 * 단절된 조각은 여기서 제거 처리하고 chunks로 돌려준다 (app이 물리 드랍 생성).
 */
export function applyCut(state, u, v, radiusCells, amount) {
  const { x: cx, y: cy } = cellIndex(u, v);
  const newlyCut = [];
  const r = Math.max(0.4, radiusCells);
  const reach = Math.ceil(r);
  for (let y = cy - reach; y <= cy + reach; y += 1) {
    for (let x = cx - reach; x <= cx + reach; x += 1) {
      if (x < 0 || y < 0 || x >= CUT_GRID || y >= CUT_GRID) continue;
      const dist = Math.hypot(x - cx, y - cy);
      if (dist > r + 0.5) continue;
      const idx = y * CUT_GRID + x;
      if (state.integrity[idx] <= 0) continue;
      const falloff = Math.max(0.25, 1 - dist / (r + 0.75));
      state.integrity[idx] -= amount * falloff;
      if (state.integrity[idx] <= 0) {
        state.integrity[idx] = 0;
        state.cutCellCount += 1;
        newlyCut.push(idx);
      }
    }
  }
  const analysis = analyzeSupport(state);
  // 앵커 없이 단절된 덩어리는 조각으로 떨어져 나간다 (셀 제거)
  const fallenChunks = [];
  if (!analysis.shouldFall) {
    for (const chunk of analysis.chunks) {
      for (const idx of chunk.cells) state.integrity[idx] = 0;
      state.chunkCellCount += chunk.cells.length;
      fallenChunks.push({
        cells: chunk.cells.length,
        cellIndices: chunk.cells,
        fraction: chunk.cells.length / (CUT_GRID * CUT_GRID),
      });
    }
  }
  const after = fallenChunks.length ? analyzeSupport(state) : analysis;
  return {
    newlyCut,
    chunks: fallenChunks,
    supportRatio: after.supportRatio,
    loose: after.loose,
    shouldFall: after.shouldFall,
    consumed: after.consumed,
    intactCells: after.intactCells,
    mainFraction: after.mainCells / (CUT_GRID * CUT_GRID),
  };
}

/** 도구별 절단 반경(셀). 손톱깎이는 좁고, 그라인더부터 넓어진다. */
export function cutRadiusCells(toolPower) {
  return Math.min(2.2, 0.55 + Math.log2(Math.max(0.35, toolPower)) * 0.35);
}

/**
 * 마우스 이동 거리(px)를 절단량으로 환산.
 * 손톱깎이(힘 0.35)로 문짝(요구 3)을 가르면 개노가다지만 언젠간 갈린다.
 */
export function cutAmountForStroke(strokePx, toolPower, requiredPower) {
  const ratio = Math.max(0.05, Math.min(2.6, toolPower / Math.max(0.35, requiredPower)));
  return (strokePx / 190) * ratio;
}

/* ------------------------------------------------------------------ */
/* 양손 뜯기                                                           */
/* ------------------------------------------------------------------ */

/**
 * 뜯기에 필요한 힘 게이지. 지지 잔여율이 높을수록, 무거울수록 크다.
 * 느슨함 임계(0.35)에서는 현실적으로 뜯을 수 있고, 멀쩡하면 사실상 불가능하다.
 */
export function ripForceNeeded(supportRatio, weightKg) {
  return (0.8 + supportRatio * supportRatio * 14) * (1 + weightKg / 55);
}

export function createRipState(supportRatio, weightKg) {
  return { force: 0, needed: ripForceNeeded(supportRatio, weightKg) };
}

/** 당긴 거리(px)와 홀드 시간으로 힘을 모은다. */
export function applyRip(state, pullPx, holdSeconds) {
  state.force += Math.max(0, pullPx) / 260 + holdSeconds * 0.22;
  return { progress: Math.min(1, state.force / state.needed), done: state.force >= state.needed };
}

/* ------------------------------------------------------------------ */
/* 손 운반 한계                                                        */
/* ------------------------------------------------------------------ */

export const ONE_HAND_LIMIT_KG = 14;
export const TWO_HAND_LIMIT_KG = 45;

/** @returns {'one'|'two'|'too-heavy'} 작은 조각도 손으로 든다 (주머니 없음) */
export function handsNeeded(weightKg) {
  if (weightKg <= ONE_HAND_LIMIT_KG) return 'one';
  if (weightKg <= TWO_HAND_LIMIT_KG) return 'two';
  return 'too-heavy';
}

/* ------------------------------------------------------------------ */
/* 실물 가방                                                           */
/* ------------------------------------------------------------------ */

export const BAG_EMPTY_WEIGHT_KG = 2;
export const BAG_CAPACITY_KG = 60;
export const BAG_CAPACITY_VOLUME = 70; // 부피 단위 ≈ kg 상당 (납작한 부품은 더 차지)

export function createBag() {
  return { items: [], capacityKg: BAG_CAPACITY_KG, capacityVolume: BAG_CAPACITY_VOLUME };
}

/** 부품 부피 추정: 무게 기반 + 납작한 판재는 부피를 더 먹는다. */
export function itemVolume(item) {
  const flat = ['door', 'hood', 'bumper', 'armor-plate', 'bus-door', 'sunroof'];
  const factor = flat.some((id) => item.partId?.startsWith(id)) ? 1.9 : 1.15;
  return item.weightKg * factor;
}

export function bagWeight(bag) {
  return BAG_EMPTY_WEIGHT_KG + bag.items.reduce((sum, i) => sum + i.weightKg, 0);
}

export function bagVolume(bag) {
  return bag.items.reduce((sum, i) => sum + itemVolume(i), 0);
}

/** 가방에 들어가는지 (무게+부피). 단축키 자동 수납이 아니라 입구에 넣을 때 판정. */
export function canInsert(bag, item) {
  if (bagWeight(bag) - BAG_EMPTY_WEIGHT_KG + item.weightKg > bag.capacityKg) {
    return { ok: false, reason: 'too-heavy' };
  }
  if (bagVolume(bag) + itemVolume(item) > bag.capacityVolume) {
    return { ok: false, reason: 'too-big' };
  }
  return { ok: true };
}

export function bagInsert(bag, item) {
  const verdict = canInsert(bag, item);
  if (!verdict.ok) return verdict;
  bag.items.push(item);
  return { ok: true };
}

export function bagEmpty(bag) {
  const items = bag.items;
  bag.items = [];
  return items;
}

/**
 * 손에 든 부품이 열린 가방 입구 위에 실제로 와 있는지.
 * partPos/bagMouthPos = {x,y,z}. 입구 반경 안 + 입구 높이 근처여야 수납된다.
 */
export function isOverBagMouth(partPos, bagMouthPos, mouthRadius = 0.82) {
  const horizontal = Math.hypot(partPos.x - bagMouthPos.x, partPos.z - bagMouthPos.z);
  const vertical = partPos.y - bagMouthPos.y;
  return horizontal <= mouthRadius && vertical >= -0.25 && vertical <= 1.15;
}

/** 손에 든 부품이 저울 플랫폼 위에 있는지 (놓으면 바로 계량·판매). */
export function isOverScale(partPos, scalePos, platformRadius = 1.35) {
  const horizontal = Math.hypot(partPos.x - scalePos.x, partPos.z - scalePos.z);
  return horizontal <= platformRadius && partPos.y <= 2.2;
}

/* ------------------------------------------------------------------ */
/* 모드 분리: E = 갈기/잡기 전환. 두 시스템은 절대 겹치지 않는다.        */
/* ------------------------------------------------------------------ */

/**
 * 현재 모드에서 클릭이 무슨 동작인지 결정한다.
 *  - grind(갈기): 차 부품/떨어진 부품/손에 든 부품 = 절단만. 잡기 없음.
 *  - grip(잡기): 부품 잡기(양손 뜯기), 떨어진 부품 들기, 가방, NPC. 절단 없음.
 * @returns {'cut'|'grip-part'|'hold-drop'|'bag'|'npc'|null}
 */
export function resolveHandAction(mode, targetType) {
  if (!targetType) return null;
  if (mode === 'grind') {
    return targetType === 'part' || targetType === 'drop' ? 'cut' : null;
  }
  switch (targetType) {
    case 'part': return 'grip-part';
    case 'drop': return 'hold-drop';
    case 'bag': return 'bag';
    case 'npc': return 'npc';
    default: return null;
  }
}

export function toggleMode(mode) {
  return mode === 'grind' ? 'grip' : 'grind';
}

/* ------------------------------------------------------------------ */
/* 지지 약화 → 휘어짐 (무게중심 vs 지지중심 토크)                        */
/* ------------------------------------------------------------------ */

/**
 * 절단 분포에서 부품이 어느 쪽으로 얼마나 휘는지 계산한다.
 *  - 지지중심: 본체에 남은 앵커 셀들의 중심
 *  - 무게중심: 본체 셀들의 중심
 *  - 무게중심이 지지중심에서 벗어난 쪽으로 처진다. 벗어남이 클수록,
 *    지지 잔여율이 낮을수록 각도·처짐·흔들림이 커진다.
 * direction: UV 공간에서 처지는 방향 (x: 오른쪽+, y: 아래+).
 * angleRad: 최대 약 0.42rad(24°)까지 점진적으로 휜다.
 */
export function supportBend(state) {
  const components = intactComponents(state);
  const main = components.reduce(
    (best, c) => (!best || c.cells.length > best.cells.length ? c : best),
    null,
  );
  if (!main || main.cells.length === 0) {
    return { angleRad: 0, direction: { x: 0, y: 1 }, sag: 0, wobbleAmp: 0, supportRatio: 0, loose: false, torque: 0 };
  }
  let mx = 0; let my = 0; let ax = 0; let ay = 0; let anchors = 0;
  for (const idx of main.cells) {
    const x = (idx % CUT_GRID) / (CUT_GRID - 1);
    const y = Math.floor(idx / CUT_GRID) / (CUT_GRID - 1);
    mx += x; my += y;
    if (state.anchorMask[idx]) { ax += x; ay += y; anchors += 1; }
  }
  mx /= main.cells.length; my /= main.cells.length;
  const supportRatio = anchors / state.anchorTotal;
  if (anchors === 0) {
    return { angleRad: 0.42, direction: { x: 0, y: 1 }, sag: 0.16, wobbleAmp: 0.03, supportRatio: 0, loose: true, torque: 1 };
  }
  ax /= anchors; ay /= anchors;
  const dx = mx - ax;
  const dy = my - ay;
  const torque = Math.hypot(dx, dy); // 0(균형) ~ 0.7+
  const weakness = 1 - supportRatio;
  // 약해질수록 비선형으로 더 휜다. 멀쩡할 땐 거의 안 휘고, 임계 근처에서 확 처진다.
  const angleRad = Math.min(0.42, torque * 1.15 * weakness * weakness + Math.max(0, 0.35 - supportRatio) * 0.55);
  const len = torque || 1;
  return {
    angleRad,
    direction: torque > 0.001 ? { x: dx / len, y: dy / len } : { x: 0, y: 1 },
    sag: Math.min(0.16, angleRad * 0.38),
    wobbleAmp: supportRatio <= LOOSE_SUPPORT_RATIO ? (LOOSE_SUPPORT_RATIO - supportRatio + 0.04) * 0.09 : 0,
    supportRatio,
    loose: supportRatio <= LOOSE_SUPPORT_RATIO,
    torque,
  };
}

/** 긁힌 자국 스타일: 깊어질수록 넓고 밝아진다 (밝은 금속 노출). */
export function scratchStyle(depthRatio) {
  const d = Math.max(0, Math.min(1, depthRatio));
  return {
    widthPx: 2 + d * 9,
    brightness: 0.35 + d * 0.65,
    sparkCount: Math.round(2 + d * 7),
  };
}
