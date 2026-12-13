/**
 * GOIRON — CarModel
 * 경차 1대를 12개의 분해 가능한 부품 + 고정 차체로 조립한다.
 *
 * 부품 id·재질·무게·요구 힘은 `src/shared/constants.js`의 PARTS가 단일 출처다.
 * (여기서는 연출에 필요한 체력/약점/계열/제스처만 씬 내부 표로 갖는다.)
 *
 *  - 모든 부품은 자기 재질(MeshStandardMaterial, PBR)을 따로 가져서
 *    호버 하이라이트 / 내구도 변색 / 흔들림을 부품 단위로 줄 수 있다.
 *  - 부품마다 약점(Weakpoint) 스프라이트가 붙어 있고, 크리티컬 판정은 이 위치로 한다.
 *  - detachPart(id)는 부품을 차체에서 떼어내고, detachTo(target, id)로 월드 변환을
 *    유지한 채 다른 부모(씬)로 옮긴다. 이후 파편 물리는 DestructionFX가 맡는다.
 *
 * 좌표계: +X = 차 앞, +Y = 위, Z = 좌우 폭. 단위는 미터(경차 3.5m).
 * 뒷바퀴 2개는 차체 고정(액슬) — 카탈로그 12종에 맞춘 의도된 선택.
 */

import * as THREE from 'three';
import { PARTS, PART_BY_ID } from '../shared/constants.js';

const CAR_WIDTH = 1.46;
const BODY_WIDTH = 1.26;   // 메인 보디 폭 — 휀더/도어가 여기에 붙는다
const WHEEL_R = 0.285;

/** 부품 체력(작업량). 뮤즈 경제와 무관한 씬 내부 밸런싱 값. */
const PART_HP = {
  'bolt-set': 12,
  wiring: 26,
  battery: 34,
  radiator: 40,
  alternator: 40,
  door: 90,
  hood: 70,
  bumper: 60,
  'wheel-set': 130,
  exhaust: 90,
  catalytic: 110,
  'engine-block': 320,
};

/** 같은 계열은 압도적 화력에서 한 번에 우수수 뜯긴다. */
const PART_FAMILY = {
  'bolt-set': 'fastener',
  'wheel-set': 'wheel',
  door: 'panel',
  hood: 'panel',
  bumper: 'panel',
  wiring: 'harness',
  battery: 'mechanical',
  radiator: 'mechanical',
  alternator: 'mechanical',
  exhaust: 'mechanical',
  catalytic: 'mechanical',
  'engine-block': 'engine',
};

/** 부품별 기본 제스처(없으면 도구 기본값). */
const PART_GESTURE = {
  'bolt-set': 'circular',
  wiring: 'drag',
  door: 'line',
};

/** 부품 로컬 좌표계의 약점 위치 (크리티컬 판정 기준). */
const WEAKPOINT_LOCAL = {
  'bolt-set': [1.10, 0.375, 0.80],
  'wheel-set': [1.10, 0.44, 0.75],
  door: [0.02, 0.70, 0.66],
  hood: [1.60, 1.00, 0.34],
  bumper: [1.86, 0.66, 0.12],
  wiring: [1.28, 0.94, 0.46],
  battery: [1.02, 0.80, -0.38],
  radiator: [1.42, 0.49, 0.30],
  alternator: [1.16, 0.74, 0.42],
  exhaust: [-1.20, 0.30, 0.42],
  catalytic: [-0.06, 0.30, 0.34],
  'engine-block': [1.20, 0.93, 0.02],
};

/** 차량 등급별 크기/체력 배율 (CAR_TIERS 순서와 대응). */
const VEHICLE_SCALE = [1, 1.12, 1.45, 1.7, 1.92];
const VEHICLE_HP = [1, 1.7, 3.2, 5.5, 9];

/* ------------------------------------------------------------------ *
 * 텍스처 (녹 / 글로우) — 캔버스로 즉석 생성
 * ------------------------------------------------------------------ */

function makeNoiseTexture(baseHex, blotchHex, size = 256, blotches = 90) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < blotches; i += 1) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 2 + Math.random() * 14;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, blotchHex);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.18 + Math.random() * 0.5;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.globalAlpha = 0.35;
  for (let i = 0; i < 2200; i += 1) {
    const v = Math.random();
    ctx.fillStyle = v > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.15)';
    ctx.fillRect(Math.random() * size, Math.random() * size, 1.6, 1.6);
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeQuad(a, b, c, d, material) {
  const geo = new THREE.BufferGeometry();
  const verts = new Float32Array([...a, ...b, ...c, ...a, ...c, ...d]);
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, material);
}

let glowTexture = null;
function getGlowTexture() {
  if (glowTexture) return glowTexture;
  const s = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.75)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.18)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  glowTexture = new THREE.CanvasTexture(canvas);
  glowTexture.colorSpace = THREE.SRGBColorSpace;
  return glowTexture;
}

/* ------------------------------------------------------------------ *
 * 재질 팔레트
 * ------------------------------------------------------------------ */

function createPalette() {
  const rust = makeNoiseTexture('#77797d', 'rgba(120,55,20,0.9)');
  rust.repeat.set(2, 2);

  const iron = new THREE.MeshStandardMaterial({
    color: 0x9aa0a6, map: rust, side: THREE.DoubleSide, metalness: 0.86, roughness: 0.52,
  });
  const ironDark = new THREE.MeshStandardMaterial({
    color: 0x5a5f66, map: rust, side: THREE.DoubleSide, metalness: 0.8, roughness: 0.66,
  });
  const copper = new THREE.MeshStandardMaterial({
    color: 0xc07545, map: makeNoiseTexture('#b86b3c', 'rgba(60,120,90,0.8)'),
    side: THREE.DoubleSide, metalness: 0.92, roughness: 0.36,
  });
  const aluminum = new THREE.MeshStandardMaterial({
    color: 0xc3ccd3, side: THREE.DoubleSide, metalness: 0.78, roughness: 0.4,
  });
  const catalyst = new THREE.MeshStandardMaterial({
    color: 0x9a6bf2, side: THREE.DoubleSide, metalness: 0.9, roughness: 0.28,
    emissive: 0x2a0f55, emissiveIntensity: 0.6,
  });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x17181b, side: THREE.DoubleSide, metalness: 0.05, roughness: 0.94 });
  const glass = new THREE.MeshStandardMaterial({
    color: 0x16222c, side: THREE.DoubleSide, metalness: 0.4, roughness: 0.08, transparent: true, opacity: 0.62,
  });
  const plastic = new THREE.MeshStandardMaterial({ color: 0x2b2f34, side: THREE.DoubleSide, metalness: 0.15, roughness: 0.72 });
  const bay = new THREE.MeshStandardMaterial({ color: 0x14161a, side: THREE.DoubleSide, metalness: 0.5, roughness: 0.85 });
  const lamp = new THREE.MeshStandardMaterial({
    color: 0xfff2cf, side: THREE.DoubleSide, emissive: 0xffe7a8, emissiveIntensity: 1.1, roughness: 0.2,
  });

  return { rust, iron, ironDark, copper, aluminum, catalyst, rubber, glass, plastic, bay, lamp };
}

/* ------------------------------------------------------------------ *
 * PartInstance
 * ------------------------------------------------------------------ */

class PartInstance {
  constructor(def, group, { hpScale = 1, weakpointLocal = null } = {}) {
    this.def = def;
    this.id = def.id;
    this.group = group;
    this.weakpointLocal = weakpointLocal;
    this.detached = false;
    this.maxHp = Math.max(1, Math.round((PART_HP[def.id] ?? 40) * hpScale));
    this.hp = this.maxHp;
    this.basePosition = group.position.clone();
    this.baseRotation = group.rotation.clone();

    // 부품 전용 재질 복제 (호버/변색을 부품 단위로)
    this.materials = [];
    this.baseColors = [];
    group.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      if (o.material.isMeshStandardMaterial) {
        const m = o.material.clone();
        m.userData.hoverable = true;
        o.material = m;
        this.materials.push(m);
        this.baseColors.push(m.color.clone());
        if (m.emissive) {
          m.userData.baseEmissive = m.emissive.clone();
          m.userData.baseEmissiveIntensity = m.emissiveIntensity;
        }
      } else {
        this.materials.push(o.material);
        this.baseColors.push(null);
      }
    });

    this.shakeTime = 0;
    this.shakeAmp = 0;
    this.highlight = 0;
    this.highlightNow = 0;

    this._makeWeakpoint();
  }

  _makeWeakpoint() {
    const mat = new THREE.SpriteMaterial({
      map: getGlowTexture(), color: 0xffc34d, transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.raycast = () => {}; // 약점 글로우는 클릭 판정에서 제외
    const wp = this.weakpointLocal;
    if (wp) sprite.position.copy(wp);
    sprite.scale.setScalar(0.17);
    sprite.renderOrder = 3;
    this.group.add(sprite);
    this.weakpoint = sprite;
    this.weakpointBase = 0.17;
  }

  /** 월드 기준 약점 위치 */
  getWeakpointWorld(out = new THREE.Vector3()) {
    return this.weakpoint.getWorldPosition(out);
  }

  /** 피해 적용. hp 0 이하가 되면 true */
  applyDamage(amount) {
    if (this.detached) return false;
    this.hp = Math.max(0, this.hp - amount);
    const left = this.hp / this.maxHp;
    const burnt = new THREE.Color(0x33251f);
    this.materials.forEach((m, i) => {
      if (!m || !this.baseColors[i] || !m.color) return;
      m.color.copy(this.baseColors[i]).lerp(burnt, (1 - left) * 0.55);
      if (m.roughness !== undefined) m.roughness = Math.min(1, 0.4 + (1 - left) * 0.55);
    });
    this.shake(0.05 + amount * 0.002, 0.22);
    return this.hp <= 0;
  }

  shake(amp, time) {
    this.shakeAmp = Math.max(this.shakeAmp, amp);
    this.shakeTime = Math.max(this.shakeTime, time);
  }

  setHighlight(on) {
    this.highlight = on ? 1 : 0;
  }

  update(dt, elapsed) {
    this.highlightNow += (this.highlight - this.highlightNow) * Math.min(1, dt * 14);
    if (this.highlightNow > 0.001) {
      this.materials.forEach((m) => {
        if (!m || !m.emissive) return;
        m.emissive.setHex(0x2f6dff);
        m.emissiveIntensity = this.highlightNow * 0.55;
      });
    } else {
      this.materials.forEach((m) => {
        if (!m || !m.emissive) return;
        if (m.userData.baseEmissive) {
          m.emissive.copy(m.userData.baseEmissive);
          m.emissiveIntensity = m.userData.baseEmissiveIntensity ?? 0.6;
        } else {
          m.emissive.setHex(0x000000);
          m.emissiveIntensity = 1;
        }
      });
    }

    if (this.weakpoint && !this.detached) {
      const pulse = 1 + Math.sin(elapsed * 3.2 + this.basePosition.x) * 0.12;
      this.weakpoint.scale.setScalar(this.weakpointBase * pulse * (1 + this.highlightNow * 0.55));
      this.weakpoint.material.opacity = 0.35 + this.highlightNow * 0.45 + Math.sin(elapsed * 4) * 0.05;
      this.weakpoint.visible = this.hp < this.maxHp || this.highlightNow > 0.05;
    }

    if (this.shakeTime > 0) {
      this.shakeTime -= dt;
      const amp = this.shakeAmp * Math.max(0, this.shakeTime / 0.22);
      this.group.position.set(
        this.basePosition.x + (Math.random() - 0.5) * amp,
        this.basePosition.y + (Math.random() - 0.5) * amp,
        this.basePosition.z + (Math.random() - 0.5) * amp,
      );
      this.group.rotation.set(
        this.baseRotation.x + (Math.random() - 0.5) * amp * 0.6,
        this.baseRotation.y + (Math.random() - 0.5) * amp * 0.6,
        this.baseRotation.z + (Math.random() - 0.5) * amp * 0.6,
      );
      if (this.shakeTime <= 0) this.restoreTransform();
    }
  }

  restoreTransform() {
    this.group.position.copy(this.basePosition);
    this.group.rotation.copy(this.baseRotation);
    this.shakeAmp = 0;
    this.shakeTime = 0;
  }

  dispose() {
    this.materials.forEach((m) => {
      if (m && m.dispose) m.dispose();
    });
    if (this.weakpoint) {
      this.weakpoint.parent && this.weakpoint.parent.remove(this.weakpoint);
      this.weakpoint.material.dispose();
    }
  }
}

/* ------------------------------------------------------------------ *
 * CarModel
 * ------------------------------------------------------------------ */

export class CarModel {
  /**
   * @param {{ tier?: number, catalog?: Array }} options
   */
  constructor({ tier = 0, catalog = PARTS } = {}) {
    this.root = new THREE.Group();
    this.root.name = 'CarModel';
    this.shell = new THREE.Group();
    this.shell.name = 'shell';
    this.root.add(this.shell);

    this.tier = Math.max(0, Math.min(VEHICLE_SCALE.length - 1, Number(tier) || 0));
    this.scaleFactor = VEHICLE_SCALE[this.tier];
    this.hpScale = VEHICLE_HP[this.tier];

    this.palette = createPalette();
    this.parts = new Map();
    this.partOrder = [];
    this.settlePitch = 0;
    this.elapsed = 0;

    this._buildShell();
    catalog.forEach((def) => this._buildPart(def));

    this.root.scale.setScalar(this.scaleFactor);
  }

  get group() {
    return this.root;
  }

  /** 클릭을 가로막는 분해 불가 차체 메시들 (레이캐스트 occluder) */
  getOccluders() {
    return [this.shell];
  }

  /* ---------------- 차체 (분해 불가) ---------------- */

  _buildShell() {
    const p = this.palette;
    const g = this.shell;

    // 1) 메인 보디 — 옆모습 단면(휠 아치 포함)을 폭 방향으로 extrude
    const shape = new THREE.Shape();
    shape.moveTo(1.70, 0.40);
    shape.lineTo(1.72, 0.56);
    shape.lineTo(1.66, 0.61);
    shape.lineTo(1.06, 0.63);
    shape.lineTo(0.74, 0.97);
    shape.lineTo(0.18, 1.47);
    shape.lineTo(-1.30, 1.45);
    shape.lineTo(-1.55, 1.34);
    shape.lineTo(-1.78, 0.84);
    shape.lineTo(-1.72, 0.38);
    shape.lineTo(-1.44, 0.33);
    shape.absarc(-1.10, 0.33, 0.345, Math.PI, 0, true);   // 뒷바퀴 아치
    shape.lineTo(0.76, 0.33);
    shape.absarc(1.10, 0.33, 0.345, Math.PI, 0, true);    // 앞바퀴 아치
    shape.lineTo(1.70, 0.33);
    shape.closePath();

    const bodyGeo = new THREE.ExtrudeGeometry(shape, {
      depth: BODY_WIDTH, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2,
      curveSegments: 18,
    });
    bodyGeo.translate(0, 0, -BODY_WIDTH / 2);
    const body = new THREE.Mesh(bodyGeo, p.iron);
    body.castShadow = body.receiveShadow = true;
    g.add(body);

    // 2) 앞 휀더 (엔진룸 옆 벽)
    [-1, 1].forEach((side) => {
      const fender = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.34, 0.16), p.iron);
      fender.position.set(1.30, 0.76, side * 0.60);
      fender.castShadow = fender.receiveShadow = true;
      g.add(fender);
    });

    // 3) 엔진룸 바닥 / 벽 (보닛을 떼면 드러나는 부분)
    const bayFloor = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.05, 1.10), p.bay);
    bayFloor.position.set(1.30, 0.50, 0);
    bayFloor.receiveShadow = true;
    g.add(bayFloor);

    const firewall = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.46, 1.16), p.bay);
    firewall.position.set(0.93, 0.75, 0);
    g.add(firewall);

    // 4) 트렁크
    const trunk = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.10, 1.30), p.ironDark);
    trunk.position.set(-1.62, 1.02, 0);
    trunk.castShadow = true;
    g.add(trunk);

    // 5) 유리 — 앞유리 / 뒷유리 / 뒤쪽 사이드 (차체 단면에 딱 맞는 쿼드)
    g.add(makeQuad(
      [0.772, 0.968, -0.60], [0.772, 0.968, 0.60],
      [0.188, 1.478, 0.575], [0.188, 1.478, -0.575], p.glass,
    ));
    g.add(makeQuad(
      [-1.545, 1.335, -0.545], [-1.545, 1.335, 0.545],
      [-1.782, 0.855, 0.52], [-1.782, 0.855, -0.52], p.glass,
    ));
    [-1, 1].forEach((side) => {
      const z = side * (BODY_WIDTH / 2 + 0.006);
      g.add(makeQuad(
        [-0.78, 1.40, z], [-1.34, 1.35, z], [-1.34, 1.10, z], [-0.78, 1.03, z], p.glass,
      ));
    });

    // 6) 실내 (시트/스티어링)
    [-0.16, 0.16].forEach((z) => {
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.42, 0.34), p.plastic);
      seat.position.set(-0.30, 0.80, z);
      seat.castShadow = true;
      g.add(seat);
    });
    const steering = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.025, 8, 20), p.plastic);
    steering.position.set(0.12, 1.02, -0.34);
    steering.rotation.y = Math.PI / 2;
    steering.rotation.x = 0.45;
    g.add(steering);

    // 7) 고정 뒷바퀴 + 액슬 (분해 대상 아님)
    [-1, 1].forEach((side) => {
      const w = this._makeWheel(p);
      w.position.set(-1.10, WHEEL_R, side * 0.685);
      w.rotation.y = side > 0 ? 0 : Math.PI;
      g.add(w);
    });
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, BODY_WIDTH + 0.1, 10), p.ironDark);
    axle.rotation.x = Math.PI / 2;
    axle.position.set(-1.10, WHEEL_R, 0);
    g.add(axle);

    // 8) 뒷범퍼 (고정)
    const rb = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 1.42), p.plastic);
    rb.position.set(-1.76, 0.56, 0);
    rb.castShadow = true;
    g.add(rb);

    // 9) 앞 마스크 (범퍼 위 ~ 보닛 아래 틈을 막아 엔진룸이 비치지 않게)
    const mask = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.30, 1.26), p.plastic);
    mask.position.set(1.665, 0.755, 0);
    mask.castShadow = mask.receiveShadow = true;
    g.add(mask);

    // 10) 헤드/테일 램프
    [-1, 1].forEach((side) => {
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.26), p.lamp);
      head.position.set(1.695, 0.82, side * 0.50);
      g.add(head);
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.10, 0.24),
        new THREE.MeshStandardMaterial({ color: 0x6b1414, emissive: 0x3d0606, roughness: 0.4 }));
      tail.position.set(-1.76, 0.80, side * 0.5);
      g.add(tail);
    });
  }

  _makeWheel(p) {
    const wheel = new THREE.Group();
    const tire = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.075, 12, 26), p.rubber);
    tire.castShadow = true;
    wheel.add(tire);

    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.11, 18), p.aluminum);
    rim.rotation.x = Math.PI / 2;
    wheel.add(rim);

    for (let i = 0; i < 5; i += 1) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.035, 0.02), p.aluminum);
      spoke.position.set(Math.cos((i / 5) * Math.PI * 2) * 0.07, Math.sin((i / 5) * Math.PI * 2) * 0.07, 0.056);
      spoke.rotation.z = (i / 5) * Math.PI * 2;
      wheel.add(spoke);
    }
    return wheel;
  }

  _makeBoltCluster(side, p) {
    const group = new THREE.Group();
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.03, 20), p.iron);
    plate.rotation.x = Math.PI / 2;
    plate.position.z = 0.02;
    plate.castShadow = true;
    group.add(plate);

    const nutGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.07, 6);
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const nut = new THREE.Mesh(nutGeo, p.ironDark);
      nut.position.set(Math.cos(a) * 0.115, Math.sin(a) * 0.115, 0.05);
      nut.rotation.x = Math.PI / 2;
      nut.castShadow = true;
      group.add(nut);
    }
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.09, 8), p.iron);
    cap.rotation.x = Math.PI / 2;
    cap.position.z = 0.055;
    group.add(cap);

    group.position.set(1.10, WHEEL_R, side * 0.775);
    group.rotation.y = side > 0 ? 0 : Math.PI;
    return group;
  }

  _makeDoorPanel(side, p) {
    const group = new THREE.Group();

    const shape = new THREE.Shape();
    shape.moveTo(-0.60, 0.0);
    shape.lineTo(0.62, 0.02);
    shape.lineTo(0.62, 0.60);
    shape.lineTo(-0.50, 0.62);
    shape.lineTo(-0.60, 0.30);
    shape.lineTo(-0.60, 0.0);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.05, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 1,
    });
    geo.translate(0, 0, -0.025);
    const panel = new THREE.Mesh(geo, p.iron);
    panel.castShadow = panel.receiveShadow = true;
    group.add(panel);

    // 창문 (문에 붙어 함께 떨어짐)
    const winShape = new THREE.Shape();
    winShape.moveTo(-0.50, 0.30);
    winShape.lineTo(0.44, 0.32);
    winShape.lineTo(0.44, 0.56);
    winShape.lineTo(-0.44, 0.58);
    winShape.lineTo(-0.50, 0.30);
    const winGeo = new THREE.ExtrudeGeometry(winShape, { depth: 0.01, bevelEnabled: false });
    winGeo.translate(0, 0, 0.03);
    group.add(new THREE.Mesh(winGeo, p.glass));

    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.03, 0.03), p.ironDark);
    handle.position.set(-0.30, 0.22, 0.05);
    group.add(handle);

    const molding = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.035, 0.02), p.ironDark);
    molding.position.set(0.02, 0.06, 0.05);
    group.add(molding);

    group.position.set(0.02, 0.60, side * (BODY_WIDTH / 2 + 0.025));
    if (side < 0) group.rotation.y = Math.PI;
    return group;
  }

  /* ---------------- 부품 12종 ---------------- */

  _buildPart(def) {
    const builder = this[`_part_${def.id.replace(/-/g, '_')}`];
    if (!builder) {
      console.warn(`[CarModel] 부품 빌더 없음: ${def.id}`);
      return null;
    }
    const group = builder.call(this);
    group.name = `part:${def.id}`;
    group.userData.partId = def.id;
    this.root.add(group);

    // 약점 좌표는 차 기준으로 적어두고, 부품 그룹 로컬로 변환한다
    const wpCar = WEAKPOINT_LOCAL[def.id];
    const weakpointLocal = wpCar
      ? new THREE.Vector3(wpCar[0], wpCar[1], wpCar[2]).sub(group.position)
      : null;

    const instance = new PartInstance(def, group, {
      hpScale: this.hpScale,
      weakpointLocal,
    });
    instance.family = PART_FAMILY[def.id] || 'panel';
    instance.gesture = PART_GESTURE[def.id] || null;
    this.parts.set(def.id, instance);
    this.partOrder.push(instance);
    return instance;
  }

  _part_bolt_set() {
    const group = new THREE.Group();
    group.add(this._makeBoltCluster(1, this.palette));
    group.add(this._makeBoltCluster(-1, this.palette));
    return group;
  }

  _part_wheel_set() {
    const group = new THREE.Group();
    [1, -1].forEach((side) => {
      const w = this._makeWheel(this.palette);
      w.position.set(1.10, WHEEL_R, side * 0.685);
      w.rotation.y = side > 0 ? 0 : Math.PI;
      group.add(w);
    });
    return group;
  }

  _part_bumper() {
    const p = this.palette;
    const group = new THREE.Group();
    group.position.set(1.78, 0.62, 0);

    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.26, 1.44), p.plastic);
    bar.castShadow = bar.receiveShadow = true;
    group.add(bar);

    const lip = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.08, 1.30), p.plastic);
    lip.position.set(0.02, -0.15, 0);
    group.add(lip);

    const grille = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 0.70), p.bay);
    grille.position.set(0.11, 0.04, 0);
    group.add(grille);

    [-1, 1].forEach((s) => {
      const fog = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.04, 12), p.lamp);
      fog.rotation.z = Math.PI / 2;
      fog.position.set(0.11, -0.06, s * 0.46);
      group.add(fog);
    });
    return group;
  }

  _part_hood() {
    const p = this.palette;
    const group = new THREE.Group();
    group.position.set(1.30, 0.945, 0);
    group.rotation.z = -0.055;

    const shape = new THREE.Shape();
    shape.moveTo(-0.32, -0.62);
    shape.lineTo(0.32, -0.62);
    shape.lineTo(0.34, 0.60);
    shape.lineTo(-0.30, 0.60);
    shape.lineTo(-0.32, -0.62);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.045, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.012, bevelSegments: 1,
    });
    geo.rotateX(-Math.PI / 2);
    const panel = new THREE.Mesh(geo, p.iron);
    panel.castShadow = panel.receiveShadow = true;
    group.add(panel);

    [-0.30, 0.30].forEach((z) => {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.60, 0.02, 0.05), p.ironDark);
      rib.position.set(0.0, 0.02, z);
      group.add(rib);
    });
    const latch = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.03, 0.12), p.ironDark);
    latch.position.set(0.30, 0.02, 0);
    group.add(latch);
    return group;
  }

  _part_door() {
    const group = new THREE.Group();
    group.add(this._makeDoorPanel(1, this.palette));
    group.add(this._makeDoorPanel(-1, this.palette));
    return group;
  }

  _part_wiring() {
    const p = this.palette;
    const group = new THREE.Group();

    // 방화벽 → 엔진룸 오른쪽을 가로지르는 메인 하니스 (보닛을 열면 바로 보인다)
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.90, 0.88, 0.28),
      new THREE.Vector3(1.06, 0.92, 0.42),
      new THREE.Vector3(1.28, 0.92, 0.46),
      new THREE.Vector3(1.44, 0.90, 0.40),
    ]);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 80, 0.032, 7), p.copper);
    tube.castShadow = true;
    group.add(tube);

    // 알터네이터로 내려가는 가지
    const branch = new THREE.CatmullRomCurve3([
      new THREE.Vector3(1.10, 0.91, 0.44),
      new THREE.Vector3(1.13, 0.78, 0.40),
      new THREE.Vector3(1.16, 0.74, 0.42),
    ]);
    group.add(new THREE.Mesh(new THREE.TubeGeometry(branch, 24, 0.022, 6), p.copper));

    // 커넥터 블록 (집게로 잡기 좋은 손잡이 역할)
    [[0.90, 0.88, 0.28], [1.44, 0.90, 0.40], [1.16, 0.74, 0.42]].forEach(([x, y, z]) => {
      const block = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 0.14), p.plastic);
      block.position.set(x, y, z);
      block.castShadow = true;
      group.add(block);
    });
    return group;
  }

  _part_battery() {
    const p = this.palette;
    const group = new THREE.Group();
    group.position.set(1.03, 0.68, -0.38);

    const box = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.24, 0.20), p.plastic);
    box.castShadow = box.receiveShadow = true;
    group.add(box);

    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.03, 0.21), p.ironDark);
    lid.position.y = 0.13;
    group.add(lid);

    [-0.09, 0.09].forEach((z) => {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.07, 8), p.copper);
      post.position.set(0.10, 0.15, z);
      group.add(post);
    });
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.02, 0.05), p.ironDark);
    strap.position.y = 0.10;
    group.add(strap);
    return group;
  }

  _part_alternator() {
    const p = this.palette;
    const group = new THREE.Group();
    group.position.set(1.16, 0.64, 0.42);

    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.20, 18), p.copper);
    body.rotation.z = Math.PI / 2;
    body.castShadow = true;
    group.add(body);

    const pulley = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 16), p.ironDark);
    pulley.rotation.z = Math.PI / 2;
    pulley.position.x = 0.115;
    group.add(pulley);

    // 감긴 구리선 느낌
    for (let i = 0; i < 5; i += 1) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.098, 0.012, 6, 16), p.copper);
      ring.rotation.y = Math.PI / 2;
      ring.position.x = -0.06 + i * 0.03;
      group.add(ring);
    }
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.10, 0.05), p.ironDark);
    bracket.position.set(-0.05, -0.10, 0.02);
    group.add(bracket);
    return group;
  }

  _part_radiator() {
    const p = this.palette;
    const group = new THREE.Group();
    group.position.set(1.50, 0.66, 0);

    const core = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.36, 0.92), p.aluminum);
    group.add(core);

    for (let i = 0; i < 11; i += 1) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.34, 0.012), p.ironDark);
      fin.position.set(0, 0, -0.42 + i * 0.084);
      group.add(fin);
    }

    const tankTop = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.055, 0.94), p.plastic);
    tankTop.position.set(0, 0.20, 0);
    group.add(tankTop);

    const hose = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.34, 8), p.rubber);
    hose.rotation.z = Math.PI / 2;
    hose.position.set(-0.10, -0.20, 0.30);
    group.add(hose);
    return group;
  }

  _part_catalytic() {
    const p = this.palette;
    const group = new THREE.Group();
    group.position.set(-0.06, 0.215, 0.34);

    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.075, 0.34, 16), p.catalyst);
    body.rotation.z = Math.PI / 2;
    body.castShadow = true;
    group.add(body);

    [-0.18, 0.18].forEach((x) => {
      const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.10, 0.03, 16), p.ironDark);
      flange.rotation.z = Math.PI / 2;
      flange.position.x = x;
      group.add(flange);
    });

    [-0.30, 0.30].forEach((x) => {
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.05, 6), p.iron);
      bolt.rotation.z = Math.PI / 2;
      bolt.position.set(x, 0.06, 0);
      group.add(bolt);
    });
    return group;
  }

  _part_exhaust() {
    const p = this.palette;
    const group = new THREE.Group();

    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 2.3, 10), p.ironDark);
    pipe.rotation.z = Math.PI / 2;
    pipe.position.set(-0.25, 0.245, 0.44);
    pipe.castShadow = true;
    group.add(pipe);

    const muffler = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.62, 14), p.iron);
    muffler.rotation.z = Math.PI / 2;
    muffler.position.set(-1.28, 0.245, 0.44);
    muffler.castShadow = true;
    group.add(muffler);

    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.18, 10), p.iron);
    tip.rotation.z = Math.PI / 2;
    tip.position.set(-1.66, 0.245, 0.44);
    group.add(tip);

    // 행거 (고무 마운트)
    [-0.75, -1.35].forEach((x) => {
      const hanger = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.10, 0.04), p.rubber);
      hanger.position.set(x, 0.32, 0.44);
      group.add(hanger);
    });
    return group;
  }

  _part_engine_block() {
    const p = this.palette;
    const group = new THREE.Group();
    group.position.set(1.18, 0.715, 0);
    group.scale.setScalar(0.6);

    const block = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.32, 0.56), p.ironDark);
    block.castShadow = block.receiveShadow = true;
    group.add(block);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.10, 0.50), p.iron);
    head.position.y = 0.20;
    group.add(head);

    const cover = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.06, 0.40), p.aluminum);
    cover.position.y = 0.275;
    group.add(cover);

    for (let i = 0; i < 4; i += 1) {
      const plug = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.13, 8), p.copper);
      plug.position.set(-0.15 + i * 0.10, 0.32, 0.12);
      group.add(plug);
    }

    for (let i = 0; i < 4; i += 1) {
      const runner = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.22, 6), p.ironDark);
      runner.rotation.x = Math.PI / 2;
      runner.position.set(-0.15 + i * 0.10, 0.10, 0.32);
      group.add(runner);
    }

    const pan = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.10, 0.44), p.iron);
    pan.position.y = -0.20;
    group.add(pan);
    return group;
  }

  /* ---------------- 조회 / 조작 ---------------- */

  getPart(id) {
    return this.parts.get(id) || null;
  }

  getParts() {
    return this.partOrder;
  }

  getAliveParts() {
    return this.partOrder.filter((p) => !p.detached);
  }

  /** 레이캐스트 히트가 속한 부품을 찾는다 */
  findPartByObject(object) {
    let o = object;
    while (o) {
      if (o.userData && o.userData.partId) return this.parts.get(o.userData.partId) || null;
      o = o.parent;
    }
    return null;
  }

  /** 부품을 분해 상태로 표시한다 (연출/물리는 호출측) */
  detachPart(id) {
    const part = this.parts.get(id);
    if (!part || part.detached) return null;
    part.detached = true;
    part.restoreTransform();
    if (part.weakpoint) part.weakpoint.visible = false;
    part.setHighlight(false);

    // 앞바퀴가 빠지면 차체가 앞으로 살짝 주저앉는다
    if (id === 'wheel-set' || id === 'bolt-set') this.settlePitch = Math.max(this.settlePitch, 0.6);
    return part;
  }

  /** 부품을 다른 부모(예: scene)로 월드 변환 유지하며 옮긴다 */
  detachTo(target, id) {
    const part = this.parts.get(id);
    if (!part) return null;
    target.attach(part.group);
    return part;
  }

  update(dt, elapsed) {
    this.elapsed = elapsed;
    this.partOrder.forEach((part) => part.update(dt, elapsed));

    if (this.settlePitch > 0) {
      this.settlePitch = Math.min(1, this.settlePitch + dt * 2.0);
      const target = -0.055 * this.settlePitch;
      this.root.rotation.z += (target - this.root.rotation.z) * Math.min(1, dt * 4);
      if (this.root.position.y > -0.02) this.root.position.y -= dt * 0.03;
    }
  }

  dispose() {
    this.partOrder.forEach((p) => p.dispose());
    this.root.traverse((o) => {
      if (o.isMesh && o.geometry) o.geometry.dispose();
    });
    Object.values(this.palette).forEach((m) => {
      if (m && m.isMaterial) {
        if (m.map) m.map.dispose();
        m.dispose();
      }
    });
    this.root.parent && this.root.parent.remove(this.root);
    this.parts.clear();
    this.partOrder.length = 0;
  }
}

export { CAR_WIDTH, BODY_WIDTH, WHEEL_R, PART_HP, PART_FAMILY };
