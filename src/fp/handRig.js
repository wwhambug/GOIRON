/**
 * 손 리그 — 1인칭 좌/우 손 하나를 담당하는 범용 구조.
 *
 * 새 최종 스펙(양손 컨트롤: 좌클릭=왼손, 우클릭=오른손 / 손톱깎이→상위 도구)에
 * 맞춰 손과 도구를 분리했다. HandRig 하나가 "손 + 소켓 + 장착 도구"를 가지므로,
 * ToolViewmodel이 HandRig를 좌/우 두 개 두고 각각 다른 도구·모션을 준다.
 *
 *  - setTool(toolId)  : 손에 장착할 도구 교체 (모르는 id는 맨손/핀셋)
 *  - setStance({...}) : 이동/달리기/작업 종류/진행도
 *  - kick(amount)     : 부품이 뜯길 때 손 반동
 *  - update(dt, elapsed, walkPhase)
 *
 * 도구 모델은 전부 절차 생성이라 외부 에셋이 없다.
 * DOM/WebAudio 없음 → Node에서도 검증 가능.
 */

import * as THREE from 'three';

/** 손별 기본 자세 (우하단/좌하단). */
const HAND_BASE = {
  right: { pos: new THREE.Vector3(0.34, -0.31, -0.58), rot: new THREE.Euler(0.2, -0.18, 0.06), sign: 1 },
  left: { pos: new THREE.Vector3(-0.34, -0.31, -0.58), rot: new THREE.Euler(0.2, 0.18, -0.06), sign: -1 },
};

export const TOOL_VIEW_META = {
  'nail-clipper': { grip: 0.0, bobScale: 0.9, label: '손톱깎이' },
  tweezers: { grip: 0.0, bobScale: 1.0, label: '핀셋' },
  wrench: { grip: 0.0, bobScale: 0.9, label: '렌치' },
  grinder: { grip: -0.01, bobScale: 0.75, label: '그라인더' },
  hydraulic: { grip: 0.0, bobScale: 0.7, label: '유압가위' },
  crane: { grip: 0.02, bobScale: 0.5, label: '크레인' },
  shredder: { grip: 0.0, bobScale: 0.55, label: '파쇄기' },
};

const COLORS = {
  metal: 0xb9c0c8,
  steel: 0x6d747c,
  darkSteel: 0x3d434a,
  rubber: 0x15161a,
  leather: 0x8a5a3a,
  denim: 0x2c3a4c,
  grinderBody: 0x2f5d43,
  yellow: 0xf2b705,
};

function standard(color, { rough = 0.6, metal = 0.4 } = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
}

function mesh(geo, material, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0 } = {}) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = false;
  m.receiveShadow = false;
  return m;
}

/* ------------------------------------------------------------------ */
/* 손 (장갑 + 소매)                                                     */
/* ------------------------------------------------------------------ */

function makeHand(sign = 1) {
  const group = new THREE.Group();
  group.name = 'gloved-hand';
  const leather = standard(COLORS.leather, { rough: 0.85, metal: 0.05 });
  const denim = standard(COLORS.denim, { rough: 0.95, metal: 0.02 });
  const cuff = standard(0x1b232d, { rough: 0.9 });

  // 장갑 낀 주먹 (도구 그립을 감싼다)
  const fist = mesh(new THREE.SphereGeometry(0.048, 12, 10), leather, { y: -0.012, z: 0.035 });
  fist.scale.set(1.05, 0.9, 1.15);
  group.add(fist);
  // 손가락 마디
  for (let i = 0; i < 3; i += 1) {
    group.add(mesh(new THREE.CapsuleGeometry(0.014, 0.036, 4, 8), leather, {
      x: (-0.018 + i * 0.019) * sign, y: 0.012, z: 0.012, rx: Math.PI / 2.1,
    }));
  }
  group.add(mesh(new THREE.CapsuleGeometry(0.016, 0.03, 4, 8), leather, {
    x: 0.04 * sign, y: 0.006, z: 0.02, rz: 0.9 * sign, rx: 0.6,
  }));

  // 소매 → 팔
  group.add(mesh(new THREE.CylinderGeometry(0.05, 0.072, 0.36, 12), denim, {
    x: 0.075 * sign, y: -0.13, z: 0.2, rx: -0.75, rz: -0.28 * sign,
  }));
  group.add(mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.035, 12), cuff, {
    x: 0.03 * sign, y: -0.045, z: 0.1, rx: -0.75, rz: -0.28 * sign,
  }));
  return group;
}

/* ------------------------------------------------------------------ */
/* 도구 모델 빌더                                                       */
/* ------------------------------------------------------------------ */

/** 손톱깎이 — 새 스펙의 시작 도구. 작고 얇은 크롬 레버 두 장 + 피벗. */
function buildNailClipper() {
  const group = new THREE.Group();
  const chrome = standard(COLORS.metal, { rough: 0.16, metal: 1 });
  const dark = standard(COLORS.darkSteel, { rough: 0.4, metal: 0.8 });

  // 아래 판 (날이 달린 몸통)
  const lower = mesh(new THREE.BoxGeometry(0.045, 0.008, 0.11), chrome, { y: -0.006, z: -0.01 });
  group.add(lower);
  // 위 레버
  const lever = new THREE.Group();
  lever.position.set(0, 0.006, 0.014);
  const leverArm = mesh(new THREE.BoxGeometry(0.035, 0.007, 0.095), chrome, { z: -0.03 });
  const thumbPad = mesh(new THREE.BoxGeometry(0.03, 0.005, 0.035), dark, { z: 0.03, y: 0.006 });
  lever.add(leverArm, thumbPad);
  group.add(lever);
  // 피벗 + 날
  group.add(mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.05, 8), dark, { z: -0.055, rz: Math.PI / 2 }));
  for (const s of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(0.012, 0.006, 0.022), chrome, { x: s * 0.012, z: -0.07 }));
  }
  // 작은 손톱 스케일(장식)
  group.add(mesh(new THREE.BoxGeometry(0.004, 0.002, 0.03), standard(0x6a6f75, { rough: 0.7 }), { x: 0.02, y: 0.004, z: 0.0 }));
  return { group, parts: { lever } };
}

function buildTweezers() {
  const group = new THREE.Group();
  const metal = standard(COLORS.metal, { rough: 0.25, metal: 0.95 });
  const rubber = standard(COLORS.rubber, { rough: 0.9, metal: 0.05 });
  group.add(mesh(new THREE.BoxGeometry(0.02, 0.014, 0.11), rubber, { z: 0.075 }));
  for (const s of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(0.006, 0.009, 0.13), metal, {
      x: s * 0.009, z: -0.045, ry: s * 0.03,
    }));
  }
  group.add(mesh(new THREE.BoxGeometry(0.014, 0.008, 0.01), metal, { z: -0.108 }));
  return { group, parts: {} };
}

function buildWrench() {
  const group = new THREE.Group();
  const metal = standard(COLORS.steel, { rough: 0.34, metal: 0.9 });
  const chrome = standard(COLORS.metal, { rough: 0.18, metal: 1 });
  group.add(mesh(new THREE.BoxGeometry(0.026, 0.02, 0.28), metal, { z: 0.06 }));
  group.add(mesh(new THREE.BoxGeometry(0.034, 0.028, 0.1), standard(COLORS.rubber, { rough: 0.9 }), { z: 0.16 }));
  group.add(mesh(new THREE.BoxGeometry(0.075, 0.022, 0.05), chrome, { z: -0.09 }));
  for (const s of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(0.022, 0.022, 0.045), chrome, { x: s * 0.026, z: -0.125 }));
  }
  const nut = mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.018, 6), chrome, {
    y: 0.006, z: -0.105, rx: Math.PI / 2,
  });
  group.add(nut);
  return { group, parts: { nut } };
}

function buildGrinder() {
  const group = new THREE.Group();
  const body = standard(COLORS.grinderBody, { rough: 0.55, metal: 0.25 });
  const dark = standard(COLORS.darkSteel, { rough: 0.5, metal: 0.7 });
  const metal = standard(COLORS.metal, { rough: 0.3, metal: 0.95 });

  group.add(mesh(new THREE.CylinderGeometry(0.043, 0.038, 0.2, 14), body, { z: 0.07, rx: Math.PI / 2 }));
  group.add(mesh(new THREE.TorusGeometry(0.044, 0.008, 6, 16), dark, { z: 0.0 }));
  group.add(mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.08, 8), dark, { x: -0.06, y: 0.02, z: 0.02, rz: Math.PI / 2.2 }));
  group.add(mesh(new THREE.BoxGeometry(0.03, 0.05, 0.1), dark, { z: 0.19 }));

  const discPivot = new THREE.Group();
  discPivot.position.set(0, 0, -0.095);
  discPivot.rotation.x = Math.PI / 2;
  const disc = mesh(new THREE.CylinderGeometry(0.098, 0.098, 0.006, 28), metal, {});
  discPivot.add(disc);
  group.add(discPivot);
  const guard = mesh(new THREE.CylinderGeometry(0.106, 0.106, 0.05, 20, 1, true, 0, Math.PI * 1.3), dark, {
    z: -0.095, rx: Math.PI / 2,
  });
  guard.material.side = THREE.DoubleSide;
  group.add(guard);
  return { group, parts: { disc } };
}

function buildHydraulic() {
  const group = new THREE.Group();
  const steel = standard(COLORS.darkSteel, { rough: 0.45, metal: 0.75 });
  const metal = standard(COLORS.metal, { rough: 0.28, metal: 0.95 });
  const hoseMat = standard(0x1a1a1c, { rough: 0.9, metal: 0.05 });

  for (const s of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(0.026, 0.055, 0.28), steel, { x: s * 0.033, z: -0.03, ry: s * -0.09 }));
    group.add(mesh(new THREE.BoxGeometry(0.03, 0.05, 0.07), metal, { x: s * 0.052, z: -0.19, ry: s * -0.16 }));
  }
  group.add(mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.15, 10), metal, { y: 0.05, z: 0.06, rx: Math.PI / 2.3 }));
  group.add(mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.1, 8), metal, { z: 0.02, rz: Math.PI / 2 }));
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.02, 0.06, 0.14),
    new THREE.Vector3(0.1, 0.02, 0.2),
    new THREE.Vector3(0.14, -0.06, 0.26),
  ]);
  group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.008, 6, false), hoseMat));
  return { group, parts: {} };
}

function buildCrane() {
  const group = new THREE.Group();
  const metal = standard(COLORS.steel, { rough: 0.4, metal: 0.85 });
  const chainRoot = new THREE.Group();
  chainRoot.position.set(0, 0.16, 0);
  for (let i = 0; i < 9; i += 1) {
    chainRoot.add(mesh(new THREE.TorusGeometry(0.017, 0.005, 5, 10), metal, {
      y: -i * 0.036, rx: Math.PI / 2, ry: (i % 2) * (Math.PI / 2),
    }));
  }
  chainRoot.add(mesh(new THREE.TorusGeometry(0.045, 0.012, 6, 14, Math.PI * 1.5), metal, {
    y: -9 * 0.036 - 0.04, rx: Math.PI / 2, rz: 0.4,
  }));
  chainRoot.add(mesh(new THREE.BoxGeometry(0.012, 0.05, 0.012), metal, { y: -9 * 0.036 - 0.005 }));
  group.add(chainRoot);
  return { group, parts: { chainRoot } };
}

function buildShredder() {
  const group = new THREE.Group();
  const body = standard(0x5a3b26, { rough: 0.7, metal: 0.3 });
  const metal = standard(COLORS.steel, { rough: 0.35, metal: 0.9 });
  const dark = standard(COLORS.darkSteel, { rough: 0.5, metal: 0.7 });

  group.add(mesh(new THREE.BoxGeometry(0.18, 0.1, 0.16), body, {}));
  group.add(mesh(new THREE.BoxGeometry(0.04, 0.12, 0.08), dark, { z: 0.13, rx: 0.3 }));
  const drumPivot = new THREE.Group();
  drumPivot.position.set(0, 0, -0.085);
  drumPivot.rotation.z = Math.PI / 2;
  const drum = mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.13, 14), metal, {});
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    const tooth = mesh(new THREE.BoxGeometry(0.022, 0.03, 0.13), dark, {
      x: Math.cos(a) * 0.066, y: Math.sin(a) * 0.066,
    });
    tooth.rotation.z = a;
    drum.add(tooth);
  }
  drumPivot.add(drum);
  group.add(drumPivot);
  return { group, parts: { drum } };
}

export const TOOL_BUILDERS = {
  'nail-clipper': buildNailClipper,
  nailclipper: buildNailClipper,
  tweezers: buildTweezers,
  wrench: buildWrench,
  grinder: buildGrinder,
  hydraulic: buildHydraulic,
  crane: buildCrane,
  shredder: buildShredder,
};

/** 맨손(빈 소켓) — 도구 없이 잡기만 할 때. */
function buildBareHand() {
  return { group: new THREE.Group(), parts: {} };
}

export function buildToolModel(toolId) {
  const builder = TOOL_BUILDERS[toolId];
  const built = builder ? builder() : buildBareHand();
  built.group.name = `ToolView:${toolId ?? 'bare'}`;
  built.group.visible = false;
  return built;
}

/* ------------------------------------------------------------------ */
/* HandRig                                                             */
/* ------------------------------------------------------------------ */

export class HandRig {
  /**
   * @param {'left'|'right'} side
   */
  constructor(side = 'right') {
    this.side = side === 'left' ? 'left' : 'right';
    const base = HAND_BASE[this.side];
    this.sign = base.sign;
    this.root = new THREE.Group();
    this.root.name = `HandRig:${this.side}`;
    this.basePosition = base.pos.clone();
    this.baseRotation = base.rot.clone();
    this.root.position.copy(this.basePosition);
    this.root.rotation.copy(this.baseRotation);

    this.hand = makeHand(this.sign);
    this.root.add(this.hand);

    // 도구 소켓 — 도구는 손 기준 원점에 장착된다
    this.socket = new THREE.Group();
    this.socket.name = `${this.side}-tool-socket`;
    this.root.add(this.socket);

    this.models = {};
    for (const id of Object.keys(TOOL_BUILDERS)) {
      const model = buildToolModel(id);
      this.socket.add(model.group);
      this.models[id] = { ...model, meta: TOOL_VIEW_META[id] ?? { grip: 0, bobScale: 1 } };
    }
    this.bare = buildToolModel(null);
    this.socket.add(this.bare.group);

    this.currentTool = null;
    this.stance = { moving: false, running: false, working: false, kind: null, progress: 0 };
    this.phase = 0;
    this.spin = 0;
    this.recoil = 0;
    this.smoothed = new THREE.Vector3();
    this.setTool('nail-clipper');
  }

  /** @returns {string} 실제 장착된 도구 id (없으면 'bare') */
  setTool(toolId) {
    const id = toolId == null ? 'bare' : (this.models[toolId] ? toolId : 'bare');
    if (this.currentTool === id) return id;
    this.currentTool = id;
    for (const [key, model] of Object.entries(this.models)) model.group.visible = key === id;
    this.bare.group.visible = id === 'bare';
    return id;
  }

  setStance({ moving = false, running = false, working = false, kind = null, progress = 0 } = {}) {
    this.stance.moving = Boolean(moving);
    this.stance.running = Boolean(running);
    this.stance.working = Boolean(working);
    this.stance.kind = kind;
    this.stance.progress = progress;
  }

  kick(amount = 0.04) {
    this.recoil = Math.min(0.09, this.recoil + amount);
  }

  update(dt, elapsed = 0, walkPhase = null) {
    const step = Math.min(Math.max(dt, 0), 0.05);
    this.phase += step;
    const stance = this.stance;
    const model = this.currentTool === 'bare' ? null : this.models[this.currentTool];
    const meta = model?.meta ?? { bobScale: 1 };
    const phase = walkPhase ?? this.phase;

    // 걷기 봅: 좌우/상하 + 살짝 롤 (두 손이 같은 걸음 리듬을 공유)
    const walkAmp = stance.moving ? (stance.running ? 1.35 : 1) * meta.bobScale : 0.22;
    const bobX = Math.cos(phase * 0.5) * 0.012 * walkAmp * this.sign;
    const bobY = Math.sin(phase) * 0.01 * walkAmp;
    const breathe = Math.sin(elapsed * 1.7) * 0.0025;

    let tx = this.basePosition.x + bobX;
    let ty = this.basePosition.y + bobY + breathe;
    let tz = this.basePosition.z;
    let rx = this.baseRotation.x;
    let ry = this.baseRotation.y;
    let rz = this.baseRotation.z + (stance.moving ? Math.sin(phase * 0.5) * 0.018 * this.sign : 0);

    if (stance.working) {
      const p = Math.min(1, Math.max(0, stance.progress));
      if (stance.kind === 'sand') {
        const rub = Math.sin(this.phase * 42);
        tx += rub * 0.05 * this.sign;
        ty += Math.cos(this.phase * 42) * 0.016 - 0.01;
        rz += rub * 0.24 * this.sign;
        rx += 0.05;
        tz -= 0.02;
      } else if (stance.kind === 'bolt') {
        this.spin += step * (5.5 + p * 5) * this.sign;
        tx += Math.cos(this.spin) * 0.013;
        ty += Math.sin(this.spin) * 0.013;
        rz += 0.08 * this.sign;
      } else if (stance.kind === 'pull') {
        const tug = Math.sin(this.phase * 7.5) * 0.5 + 0.5;
        tz -= 0.02 + tug * 0.07;
        ty -= tug * 0.045;
        rx -= tug * 0.14;
      } else {
        const jitter = 0.004 + p * 0.004;
        tx += (Math.random() - 0.5) * jitter * 2;
        ty += (Math.random() - 0.5) * jitter * 2;
        tz -= 0.015;
        rx -= 0.04;
      }
      if (this.currentTool === 'grinder') {
        tx += (Math.random() - 0.5) * 0.003;
        ty += (Math.random() - 0.5) * 0.003;
      }
    }

    // 도구별 부속 애니메이션
    if (model?.parts.disc) model.parts.disc.rotation.y += step * (stance.working && this.currentTool === 'grinder' ? 62 : 0);
    if (model?.parts.lever) {
      model.parts.lever.rotation.x = stance.working ? Math.sin(this.phase * 18) * 0.28 : Math.sin(elapsed * 1.2) * 0.03;
    }
    if (model?.parts.nut) {
      if (stance.working && stance.kind === 'bolt') model.parts.nut.rotation.y = this.spin;
      else model.parts.nut.rotation.y = 0;
    }
    if (model?.parts.chainRoot) {
      model.parts.chainRoot.rotation.z = Math.sin(elapsed * 1.3) * 0.06 * (stance.moving ? 1.9 : 1);
      model.parts.chainRoot.rotation.x = Math.cos(elapsed * 1.1) * 0.03;
    }
    if (model?.parts.drum) model.parts.drum.rotation.y += step * (stance.working ? 9 : 0.6);

    // 반동 감쇠
    this.recoil = Math.max(0, this.recoil - step * 0.6);
    tz += this.recoil;
    rx -= this.recoil * 1.4;

    // 부드럽게 따라가기 (봅이 딱딱하지 않게)
    const k = 1 - Math.exp(-22 * step);
    this.smoothed.set(tx, ty, tz);
    this.root.position.lerp(this.smoothed, k);
    this.root.rotation.x += (rx - this.root.rotation.x) * k;
    this.root.rotation.y += (ry - this.root.rotation.y) * k;
    this.root.rotation.z += (rz - this.root.rotation.z) * k;
  }
}
