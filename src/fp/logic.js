/**
 * FP 노가다 순수 로직 — Three/DOM 없이 단위 테스트 가능하게 분리.
 *
 *  - 부품 손조작(사포질/볼트 풀기/당기기/홀드) 진행도 모델
 *  - 원형 드래그(볼트) 각도 추적
 *  - 떨어진 부품의 간단 물리(중력·바닥 바운스·회전 감쇠)
 *  - 운반(손/수레) 무게 제한
 *  - 플레이어 원 vs AABB 충돌 해소
 */

/** 부품별 손조작 종류. sand=사포/칫솔 문지르기, bolt=원형 드래그,
 *  pull=홀드+당기기, hold=꾹 누르기 게이지. */
export const WORK_KIND = {
  'bolt-left': 'bolt', 'bolt-right': 'bolt',
  wiring: 'pull',
  battery: 'pull',
  radiator: 'sand',
  alternator: 'hold',
  'door-left': 'sand', 'door-right': 'sand',
  hood: 'sand',
  bumper: 'sand',
  'wheel-left': 'bolt', 'wheel-right': 'bolt', 'wheel-rear-left': 'bolt', 'wheel-rear-right': 'bolt',
  exhaust: 'hold',
  catalytic: 'hold',
  'engine-block': 'hold',
  sunroof: 'sand',
  turbo: 'hold',
  gearbox: 'hold',
  chassis: 'hold',
  'bus-door': 'sand',
  'aircon-unit': 'hold',
  'chrome-trim': 'sand',
  'v8-engine': 'hold',
  'armor-left': 'sand', 'armor-right': 'sand',
  cannon: 'hold',
  'shell-roof': 'sand', 'shell-left': 'sand', 'shell-right': 'sand',
  'shell-front': 'sand', 'shell-rear': 'sand', 'shell-floor': 'sand',
  'glass-front': 'sand', 'glass-rear': 'sand', 'glass-left': 'sand', 'glass-right': 'sand',
  interior: 'pull',
};

export const WORK_LABEL = {
  sand: '사포/칫솔로 문질러 녹 제거 (좌클릭 홀드 + 마우스 문지르기)',
  bolt: '렌치로 볼트 풀기 (좌클릭 홀드 + 마우스 빙글빙글)',
  pull: '핀셋으로 잡고 당기기 (좌클릭 홀드 + 마우스 아래로 당기기)',
  hold: '꾹 눌러서 뜯기 (좌클릭 홀드)',
};

/** 볼트 개수 (bolt 종류만). */
export function boltCountFor(partId) {
  return partId.startsWith('wheel-') ? 4 : 3;
}

/**
 * 부품 하나의 작업 상태.
 * workNeeded 단위는 종류마다 다르다:
 *  - sand: 마우스 이동 픽셀 누적
 *  - bolt: 라디안 누적 (볼트당 2바퀴)
 *  - pull: 아래 방향 픽셀 누적
 *  - hold: 초
 */
export function createWorkState(part) {
  const kind = WORK_KIND[part.partId] ?? 'hold';
  const tough = Math.max(1, part.requiredPower ?? 1);
  let needed;
  if (kind === 'sand') needed = 2600 + tough * 900; // 문지른 픽셀
  else if (kind === 'bolt') needed = boltCountFor(part.partId) * Math.PI * 4; // 볼트당 2바퀴
  else if (kind === 'pull') needed = 700 + tough * 350;
  else needed = 2.2 + tough * 0.9; // 초
  return {
    partId: part.partId,
    kind,
    requiredPower: tough,
    work: 0,
    needed,
    boltsTotal: kind === 'bolt' ? boltCountFor(part.partId) : 0,
  };
}

export function workProgress(state) {
  return Math.min(1, state.work / state.needed);
}

/** 느슨해지기 시작하는 지점 (부품이 처지고 흔들린다). */
export const LOOSEN_AT = 0.65;

export function isLoosened(state) {
  return workProgress(state) >= LOOSEN_AT;
}

export function boltsLoosened(state) {
  if (state.kind !== 'bolt') return 0;
  return Math.min(state.boltsTotal, Math.floor(workProgress(state) * state.boltsTotal));
}

/**
 * 도구 힘 배율. 요구 힘보다 약해도 개노가다로 끝까지 뜯을 수는 있다
 * (칫솔로 엔진 블록도 언젠간 떨어진다). 다만 몇 배로 오래 걸리니
 * 도구 업그레이드가 체감된다.
 */
function rateFor(state, toolPower) {
  const ratio = toolPower / state.requiredPower;
  return Math.min(3, Math.max(0.16, ratio));
}

function applyWork(state, amount, toolPower) {
  if (amount <= 0) return { progress: workProgress(state), done: false, blocked: false };
  const before = state.work;
  state.work = Math.min(state.needed, state.work + amount * rateFor(state, toolPower));
  return {
    progress: workProgress(state),
    done: state.work >= state.needed,
    blocked: false,
    gained: state.work - before,
  };
}

/** 사포질: 마우스 이동 거리(px)만큼 녹이 닳는다. */
export function applySand(state, dragPx, toolPower) {
  return applyWork(state, dragPx, toolPower);
}

/** 볼트: 회전 각도(라디안, 절대값)만큼 풀린다. */
export function applyBoltTurn(state, angleRad, toolPower) {
  return applyWork(state, Math.abs(angleRad), toolPower);
}

/** 당기기: 아래로 당긴 픽셀 + 홀드 시간 보너스. */
export function applyPull(state, pullPx, holdSeconds, toolPower) {
  return applyWork(state, Math.max(0, pullPx) + holdSeconds * 60, toolPower);
}

/** 홀드: 누르고 있는 시간(초). */
export function applyHold(state, seconds, toolPower) {
  return applyWork(state, seconds, toolPower);
}

/**
 * PointerLock 환경의 원형 드래그 추적기.
 * 마우스 이동을 가상 오프셋으로 누적하고, 중심 기준 각도 변화를 돌려준다.
 * 플레이어가 마우스를 빙글빙글 돌리면 오프셋이 궤도를 돈다.
 */
export class CircularDrag {
  constructor(radius = 90) {
    this.radius = radius;
    this.x = radius;
    this.y = 0;
    this.angle = 0;
  }

  reset() {
    this.x = this.radius;
    this.y = 0;
    this.angle = 0;
  }

  /** @returns {number} 이번 이동으로 돈 각도(라디안, 부호 있음) */
  addMovement(dx, dy) {
    this.x += dx;
    this.y += dy;
    const len = Math.hypot(this.x, this.y);
    if (len < 12) return 0; // 중심 근처는 각도가 튀므로 무시
    if (len > this.radius * 1.6) {
      const s = (this.radius * 1.6) / len;
      this.x *= s;
      this.y *= s;
    }
    const next = Math.atan2(this.y, this.x);
    let delta = next - this.angle;
    if (delta > Math.PI) delta -= Math.PI * 2;
    if (delta < -Math.PI) delta += Math.PI * 2;
    this.angle = next;
    return delta;
  }
}

/* ------------------------------------------------------------------ */
/* 떨어진 부품 물리                                                    */
/* ------------------------------------------------------------------ */

export const GRAVITY = -16; // 게임용으로 살짝 무겁게

export function createDropBody({ position, velocity = { x: 0, y: 0, z: 0 }, radius = 0.3 }) {
  return {
    pos: { ...position },
    vel: { ...velocity },
    rot: { x: 0, y: 0, z: 0 },
    angVel: {
      x: (Math.random() - 0.5) * 6,
      y: (Math.random() - 0.5) * 6,
      z: (Math.random() - 0.5) * 6,
    },
    radius,
    resting: false,
    bounces: 0,
  };
}

/**
 * 한 스텝 적분. 바닥 y=0, 부품 중심이 radius*0.55 아래로 못 내려간다
 * (납작한 부품이 바닥에 눕는 느낌). 바운스+마찰+회전 감쇠 후 정지.
 */
export function stepDrop(body, dt) {
  if (body.resting) return body;
  const floorY = body.radius * 0.55;
  body.vel.y += GRAVITY * dt;
  body.pos.x += body.vel.x * dt;
  body.pos.y += body.vel.y * dt;
  body.pos.z += body.vel.z * dt;
  body.rot.x += body.angVel.x * dt;
  body.rot.y += body.angVel.y * dt;
  body.rot.z += body.angVel.z * dt;

  if (body.pos.y <= floorY) {
    body.pos.y = floorY;
    if (Math.abs(body.vel.y) > 1.1) {
      body.vel.y = -body.vel.y * 0.34; // 툭 튀기
      body.bounces += 1;
      body.angVel.x *= 0.55;
      body.angVel.y *= 0.55;
      body.angVel.z *= 0.55;
    } else {
      body.vel.y = 0;
    }
    // 바닥 마찰: 굴러가다 멈춘다
    const friction = Math.max(0, 1 - dt * 4.5);
    body.vel.x *= friction;
    body.vel.z *= friction;
    body.angVel.x *= friction;
    body.angVel.y *= friction;
    body.angVel.z *= friction;
    const speed = Math.hypot(body.vel.x, body.vel.z);
    if (speed < 0.06 && body.vel.y === 0) {
      body.vel.x = 0;
      body.vel.z = 0;
      body.angVel = { x: 0, y: 0, z: 0 };
      body.resting = true;
    }
  }
  return body;
}

/* ------------------------------------------------------------------ */
/* 운반 (손/수레)                                                      */
/* ------------------------------------------------------------------ */

export const CARRY_CAPACITY_KG = 100; // 수레 기준

export function createCarry(capacityKg = CARRY_CAPACITY_KG) {
  return { items: [], capacityKg };
}

export function carryWeight(carry) {
  return carry.items.reduce((sum, item) => sum + item.weightKg, 0);
}

export function canCarry(carry, weightKg) {
  return carryWeight(carry) + weightKg <= carry.capacityKg + 1e-9;
}

/** @returns {boolean} 실었으면 true (무게 초과면 false, 상태 불변) */
export function carryAdd(carry, item) {
  if (!canCarry(carry, item.weightKg)) return false;
  carry.items.push(item);
  return true;
}

export function carryClear(carry) {
  const items = carry.items;
  carry.items = [];
  return items;
}

/** 짐이 무거울수록 느려진다 (빈손 1 → 만재 0.45). */
export function carrySpeedFactor(carry) {
  const ratio = Math.min(1, carryWeight(carry) / carry.capacityKg);
  return 1 - ratio * 0.55;
}

/* ------------------------------------------------------------------ */
/* 충돌                                                                */
/* ------------------------------------------------------------------ */

/**
 * 원(플레이어) vs AABB 겹침 해소. pos를 직접 밀어내고 pos를 반환.
 * box = {minX,maxX,minZ,maxZ}
 */
export function resolveCircleAabb(pos, radius, box) {
  const cx = Math.max(box.minX, Math.min(box.maxX, pos.x));
  const cz = Math.max(box.minZ, Math.min(box.maxZ, pos.z));
  const dx = pos.x - cx;
  const dz = pos.z - cz;
  const distSq = dx * dx + dz * dz;
  if (distSq >= radius * radius) return pos;
  if (distSq > 1e-9) {
    const dist = Math.sqrt(distSq);
    pos.x = cx + (dx / dist) * radius;
    pos.z = cz + (dz / dist) * radius;
    return pos;
  }
  // 중심이 박스 안: 가장 가까운 면으로 밀어낸다
  const left = pos.x - box.minX;
  const right = box.maxX - pos.x;
  const top = pos.z - box.minZ;
  const bottom = box.maxZ - pos.z;
  const min = Math.min(left, right, top, bottom);
  if (min === left) pos.x = box.minX - radius;
  else if (min === right) pos.x = box.maxX + radius;
  else if (min === top) pos.z = box.minZ - radius;
  else pos.z = box.maxZ + radius;
  return pos;
}

/** 이동 적용 + 울타리 경계 + 콜라이더 해소. */
export function moveWithColliders(pos, delta, radius, colliders, bounds) {
  pos.x += delta.x;
  pos.z += delta.z;
  pos.x = Math.max(bounds.minX + radius, Math.min(bounds.maxX - radius, pos.x));
  pos.z = Math.max(bounds.minZ + radius, Math.min(bounds.maxZ - radius, pos.z));
  for (const box of colliders) resolveCircleAabb(pos, radius, box);
  return pos;
}
