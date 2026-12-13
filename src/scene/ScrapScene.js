/**
 * GOIRON — ScrapScene
 * Three.js 폐차장 씬: 해질녘 조명 + 콘크리트 패드 + Raycaster 조작 + 파괴 연출 연결.
 *
 * 공개 API (게임 엔진이 쓰는 계약 — src/scene/README.md 참고):
 *   new ScrapScene(container, { getToolPower, getToolId, tier })
 *   spawnCar(tier)            — 차량 등급(0~4)
 *   setTool(toolId)           — tweezers | wrench | grinder | hydraulic | crane | shredder
 *   setToolPower(mult)        — 스킬 보너스 배율(선택)
 *   onPartDetached(cb)        — cb(payload), 해제 함수 반환 (부가; 실제 통보는 bus)
 *   dispose()
 *
 * 부품이 떨어지면 `bus.emit('part:detached', { partId, material, weightKg, rarity, screenPos })`.
 * 체력·약점·제스처 같은 연출 수치는 씬 내부에 있고, 돈·창고 계산은 게임 엔진 담당.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { MATERIALS, PARTS, PART_BY_ID, TOOLS } from '../shared/constants.js';
import { bus } from '../shared/events.js';
import { CarModel } from './CarModel.js';
import { DestructionFX } from './DestructionFX.js';

/* 손맛 밸런싱 (뮤즈 경제와 무관한 씬 내부 수치) */
const TUNING = {
  tapDamage: 7.0,          // 기본 한 방 피해 (도구 힘 비율을 곱한다)
  holdRatePerSec: 10.0,    // 홀드: 초당 피해
  circularPerTurn: 22.0,   // 원형 드래그 1바퀴 피해
  linePerScreen: 26.0,     // 화면 높이 100%를 그었을 때 피해
  critMultiplier: 2.6,
  underPowerFactor: 0.05,  // 도구 힘이 요구치보다 낮을 때
  sweepRatio: 6.0,         // 도구 힘 ≥ 요구치 × 6 이면 한 번에 계열 전체 스윕
};

const CAMERA_BASE = new THREE.Vector3(4.9, 2.5, 5.4);

/** 도구별 조작 손맛 (id는 shared/constants.js의 TOOLS와 일치). */
const TOOL_FEEL = {
  tweezers: { gesture: 'hold', color: '#9fd8ff', hint: '부품을 잡고 버티기' },
  wrench: { gesture: 'circular', color: '#ffd479', hint: '볼트를 원형으로 돌리기' },
  grinder: { gesture: 'line', color: '#ff9d4d', hint: '절단선을 따라 긋기' },
  hydraulic: { gesture: 'hold', color: '#7ef7c2', hint: '물고 버티기' },
  crane: { gesture: 'tap', color: '#ff7ad9', hint: '집어서 통째로' },
  shredder: { gesture: 'tap', color: '#ff5a5a', hint: '한 방에 압축' },
};

const TOOL_MAP = Object.fromEntries(TOOLS.map((t) => [t.id, t]));

const RARITY_COLOR = {
  common: '#cfd6df', uncommon: '#6ee7a8', rare: '#7ab8ff', epic: '#c084fc',
};

/* ------------------------------------------------------------------ *
 * 환경 텍스처
 * ------------------------------------------------------------------ */

function makeConcreteTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#6f6d69';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 5000; i += 1) {
    const v = Math.random();
    ctx.fillStyle = v > 0.5 ? `rgba(255,255,255,${Math.random() * 0.07})` : `rgba(0,0,0,${Math.random() * 0.12})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
  for (let i = 0; i < 22; i += 1) {
    ctx.strokeStyle = `rgba(30,28,26,${0.08 + Math.random() * 0.16})`;
    ctx.lineWidth = 0.8 + Math.random() * 2.2;
    ctx.beginPath();
    let x = Math.random() * size;
    let y = Math.random() * size;
    ctx.moveTo(x, y);
    for (let k = 0; k < 5; k += 1) {
      x += (Math.random() - 0.5) * 80;
      y += (Math.random() - 0.5) * 80;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(28,26,24,0.55)';
  ctx.lineWidth = 3;
  ctx.strokeRect(0, 0, size, size);
  ctx.beginPath();
  ctx.moveTo(size / 2, 0); ctx.lineTo(size / 2, size);
  ctx.moveTo(0, size / 2); ctx.lineTo(size, size / 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeSkyTexture() {
  const w = 8;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0.0, '#141a2e');
  g.addColorStop(0.32, '#3d3550');
  g.addColorStop(0.55, '#8d5459');
  g.addColorStop(0.72, '#dd8a55');
  g.addColorStop(0.84, '#f6b56a');
  g.addColorStop(1.0, '#4a3a35');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSignTexture(lines, { bg = '#1c1a18', fg = '#f3c96b' } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, 484, 228);

  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((line, i) => {
    ctx.font = `900 ${i === 0 ? 74 : 46}px system-ui, "Apple SD Gothic Neo", sans-serif`;
    ctx.fillText(line, 256, 92 + i * 78);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* ------------------------------------------------------------------ *
 * ScrapScene
 * ------------------------------------------------------------------ */

export class ScrapScene {
  /**
   * @param {HTMLElement} container 캔버스를 붙일 요소
   * @param {{ tier?: number, autoStart?: boolean,
   *           getToolPower?: () => number, getToolId?: () => string }} options
   */
  constructor(container, { tier = 0, autoStart = true, getToolPower = null, getToolId = null } = {}) {
    if (!container) throw new Error('ScrapScene: container가 필요합니다');

    this.container = container;
    this.getToolPower = getToolPower;
    this.getToolId = getToolId;
    this.toolId = typeof getToolId === 'function' ? (getToolId() || 'tweezers') : 'tweezers';
    this.toolPower = 1;              // 스킬 보너스 배율 (선택)
    this.car = null;
    this.currentTier = Number(tier) || 0;
    this._listeners = new Set();
    this._feedbackListeners = new Set();
    this._delayed = [];
    this._elapsed = 0;
    this._destroyed = false;

    this._initRenderer();
    this._initScene();
    this._initLights();
    this._buildEnvironment();
    this._initInteraction();

    this.fx = new DestructionFX(this.scene, this.camera, { groundY: 0 });

    this.spawnCar(this.currentTier);
    if (autoStart) this.start();
  }

  /* ------------------------- 렌더러 / 카메라 ------------------------- */

  _initRenderer() {
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(this.container.clientWidth || 1, this.container.clientHeight || 1);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    this.container.appendChild(renderer.domElement);
    this.renderer = renderer;

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
    this.camera.position.copy(CAMERA_BASE);

    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.target.set(0, 0.85, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.enablePan = false;
    this.controls.minDistance = 2.6;
    this.controls.maxDistance = 16;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.minPolarAngle = 0.15;
    this.controls.rotateSpeed = 0.7;
    this.controls.update();

    this._resize = () => this.resize();
    window.addEventListener('resize', this._resize);
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this.resize());
      this._ro.observe(this.container);
    }
    this.resize();
  }

  _initScene() {
    const scene = new THREE.Scene();
    this.skyTexture = makeSkyTexture();
    scene.background = this.skyTexture;
    scene.fog = new THREE.Fog(0x6b4a44, 16, 52);
    this.scene = scene;

    this.raycaster = new THREE.Raycaster();
    this.pointerNDC = new THREE.Vector2();
  }

  _initLights() {
    const scene = this.scene;

    scene.add(new THREE.HemisphereLight(0xffb383, 0x24262c, 0.65));

    const sun = new THREE.DirectionalLight(0xffa763, 3.0);
    sun.position.set(-7.5, 6.5, 5.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 0.5;
    sun.shadow.camera.far = 30;
    sun.shadow.camera.left = -8;
    sun.shadow.camera.right = 8;
    sun.shadow.camera.top = 8;
    sun.shadow.camera.bottom = -8;
    sun.shadow.bias = -0.0009;
    sun.shadow.normalBias = 0.02;
    scene.add(sun);
    this.sun = sun;

    const fill = new THREE.DirectionalLight(0x6f8bff, 0.55);
    fill.position.set(6, 3.5, -6);
    scene.add(fill);

    const lampTarget = new THREE.Object3D();
    lampTarget.position.set(0.3, 0.8, 0);
    scene.add(lampTarget);

    const workLamp = new THREE.SpotLight(0xffe2b0, 90, 16, 0.62, 0.55, 1.7);
    workLamp.position.set(3.4, 5.2, 3.0);
    workLamp.target = lampTarget;
    workLamp.castShadow = true;
    workLamp.shadow.mapSize.set(1024, 1024);
    workLamp.shadow.bias = -0.001;
    workLamp.shadow.camera.near = 1;
    workLamp.shadow.camera.far = 18;
    scene.add(workLamp);
    this.workLamp = workLamp;

    const workLamp2 = new THREE.SpotLight(0x9fc4ff, 35, 14, 0.7, 0.7, 1.8);
    workLamp2.position.set(-4.4, 3.4, -2.6);
    workLamp2.target = lampTarget;
    scene.add(workLamp2);

    this.fireLight = new THREE.PointLight(0xff8a3c, 6, 7, 2);
    this.fireLight.position.set(-3.1, 0.7, 2.6);
    scene.add(this.fireLight);
    this._fireBase = 6;
  }

  _buildEnvironment() {
    const scene = this.scene;

    this.concreteTexture = makeConcreteTexture();
    const padMat = new THREE.MeshStandardMaterial({
      map: this.concreteTexture, color: 0x9a9791, roughness: 0.94, metalness: 0.05,
    });
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), padMat);
    pad.rotation.x = -Math.PI / 2;
    pad.receiveShadow = true;
    scene.add(pad);

    const outerMat = new THREE.MeshStandardMaterial({ color: 0x2e2a27, roughness: 1 });
    const outer = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), outerMat);
    outer.rotation.x = -Math.PI / 2;
    outer.position.y = -0.02;
    outer.receiveShadow = true;
    scene.add(outer);

    const lineMat = new THREE.MeshStandardMaterial({ color: 0xd7b24a, roughness: 0.8 });
    [[0, 7.4, 15, 0.16], [0, -7.4, 15, 0.16], [7.4, 0, 0.16, 15], [-7.4, 0, 0.16, 15]]
      .forEach(([x, z, w, d]) => {
        const line = new THREE.Mesh(new THREE.PlaneGeometry(w, d), lineMat);
        line.rotation.x = -Math.PI / 2;
        line.position.set(x, 0.004, z);
        scene.add(line);
      });

    this._buildJunkyardProps();
    this._buildLampPosts();
    this._buildSign();
  }

  _buildJunkyardProps() {
    const scene = this.scene;
    const scrapMats = [
      new THREE.MeshStandardMaterial({ color: 0x7d5a3c, metalness: 0.7, roughness: 0.7 }),
      new THREE.MeshStandardMaterial({ color: 0x6a7078, metalness: 0.8, roughness: 0.6 }),
      new THREE.MeshStandardMaterial({ color: 0x8a3b2c, metalness: 0.6, roughness: 0.75 }),
      new THREE.MeshStandardMaterial({ color: 0x4b5560, metalness: 0.75, roughness: 0.65 }),
    ];
    const props = new THREE.Group();
    props.name = 'junkyard-props';

    const rand = (a, b) => a + Math.random() * (b - a);
    for (let i = 0; i < 34; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const dist = rand(9.5, 17);
      const w = rand(0.3, 1.5);
      const h = rand(0.12, 0.6);
      const d = rand(0.3, 1.2);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), scrapMats[i % scrapMats.length]);
      mesh.position.set(Math.cos(angle) * dist, h / 2 + rand(0, 0.2), Math.sin(angle) * dist);
      mesh.rotation.set(rand(-0.2, 0.2), rand(0, Math.PI), rand(-0.15, 0.15));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      props.add(mesh);
    }

    const cubeMat = new THREE.MeshStandardMaterial({ color: 0x7a4b33, metalness: 0.85, roughness: 0.55 });
    [[-9.5, 1.1, 4.2, 0.6], [-10.4, 1.1, 5.4, 1.3]].forEach(([x, y, z, rot]) => {
      const cube = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.3, 1.6), cubeMat);
      cube.position.set(x, y / 2, z);
      cube.rotation.y = rot;
      cube.castShadow = cube.receiveShadow = true;
      props.add(cube);
    });

    const tireMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.95 });
    [[5.4, 3.6], [-5.6, -4.2]].forEach(([x, z]) => {
      for (let i = 0; i < 5; i += 1) {
        const tire = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.16, 10, 20), tireMat);
        tire.rotation.x = Math.PI / 2;
        tire.position.set(x, 0.16 + i * 0.28, z);
        tire.castShadow = tire.receiveShadow = true;
        props.add(tire);
      }
    });

    const barrelMats = [
      new THREE.MeshStandardMaterial({ color: 0x8c3f2c, metalness: 0.7, roughness: 0.6 }),
      new THREE.MeshStandardMaterial({ color: 0x35625f, metalness: 0.7, roughness: 0.6 }),
    ];
    [[-3.1, 2.6], [-3.6, 2.2], [6.2, -3.2]].forEach(([x, z], i) => {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.92, 16), barrelMats[i % 2]);
      barrel.position.set(x, 0.46, z);
      barrel.castShadow = barrel.receiveShadow = true;
      props.add(barrel);
    });

    const fire = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.5, 8),
      new THREE.MeshBasicMaterial({ color: 0xff9b45, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending }),
    );
    fire.position.set(-3.1, 1.05, 2.6);
    props.add(fire);
    this._fireMesh = fire;

    const bench = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.10, 0.7), scrapMats[1]);
    bench.position.set(-2.0, 0.85, 3.4);
    bench.castShadow = bench.receiveShadow = true;
    props.add(bench);
    [[-2.9, 3.4], [-1.1, 3.4]].forEach(([x, z]) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.85, 0.08), scrapMats[3]);
      leg.position.set(x, 0.42, z);
      props.add(leg);
    });

    scene.add(props);
    this.props = props;
  }

  _buildLampPosts() {
    const scene = this.scene;
    const metal = new THREE.MeshStandardMaterial({ color: 0x3a3f45, metalness: 0.8, roughness: 0.55 });
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff0c9, emissive: 0xffdca0, emissiveIntensity: 2.2, roughness: 0.3,
    });

    const posts = new THREE.Group();
    [[3.4, 3.0, 5.0], [-4.4, -2.6, 4.2]].forEach(([x, z, height]) => {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, height, 8), metal);
      pole.position.set(x, height / 2, z);
      pole.castShadow = true;
      posts.add(pole);

      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.7, 6), metal);
      arm.rotation.z = Math.PI / 2;
      arm.position.set(x - 0.3, height, z);
      posts.add(arm);

      const shade = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.2, 12, 1, true), metal);
      shade.position.set(x - 0.62, height - 0.08, z);
      posts.add(shade);

      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 10), bulbMat);
      bulb.position.set(x - 0.62, height - 0.18, z);
      posts.add(bulb);
    });
    scene.add(posts);
  }

  _buildSign() {
    this.signTexture = makeSignTexture(['왕고철 폐차장', 'GOIRON SCRAPYARD']);
    const signMat = new THREE.MeshStandardMaterial({ map: this.signTexture, roughness: 0.85 });
    const board = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.7), signMat);
    board.position.set(-6.6, 2.5, -4.4);
    board.rotation.y = 0.55;
    this.scene.add(board);

    const back = new THREE.Mesh(
      new THREE.BoxGeometry(3.5, 1.8, 0.08),
      new THREE.MeshStandardMaterial({ color: 0x22201d, roughness: 0.9 }),
    );
    back.position.copy(board.position);
    back.position.z -= 0.06;
    back.rotation.copy(board.rotation);
    this.scene.add(back);

    const postMat = new THREE.MeshStandardMaterial({ color: 0x2c2a27, roughness: 0.9 });
    [-1.5, 1.5].forEach((offset) => {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.6, 8), postMat);
      post.position.set(-6.6 + Math.cos(0.55) * offset, 1.3, -4.4 + Math.sin(0.55) * offset);
      post.castShadow = true;
      this.scene.add(post);
    });
  }

  /* ------------------------- 상호작용 ------------------------- */

  _initInteraction() {
    const canvas = this.renderer.domElement;

    this._onPointerDown = (e) => this._pointerDown(e);
    this._onPointerMove = (e) => this._pointerMove(e);
    this._onPointerUp = (e) => this._pointerUp(e);
    this._onContextMenu = (e) => e.preventDefault();

    canvas.addEventListener('pointerdown', this._onPointerDown);
    canvas.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointercancel', this._onPointerUp);
    canvas.addEventListener('contextmenu', this._onContextMenu);

    this.gesture = null;
    this.hovered = null;
    this._lastHoverCheck = 0;
    this._holdFxAt = 0;
  }

  _setPointerFromEvent(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this._rect = rect;
    this.pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    return this.pointerNDC;
  }

  _raycastPart() {
    if (!this.car) return null;
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
    const targets = [
      ...this.car.getAliveParts().map((p) => p.group),
      ...this.car.getOccluders(),
    ];
    if (!targets.length) return null;
    const hits = this.raycaster.intersectObjects(targets, true);
    if (!hits.length) return null;
    const hit = hits[0];
    const part = this.car.findPartByObject(hit.object);
    // 차체(분해 불가 메시)가 먼저 맞았다면 그 뒤 부품은 가려진 것
    if (!part || part.detached) return null;
    return { part, point: hit.point, normal: hit.face ? hit.face.normal.clone() : new THREE.Vector3(0, 1, 0) };
  }

  /** 현재 유효 도구 힘 (게임 엔진 값 × 씬 배율) */
  getPower() {
    const base = typeof this.getToolPower === 'function'
      ? Number(this.getToolPower())
      : (TOOL_MAP[this.toolId]?.power ?? 1);
    return Math.max(0.1, (Number.isFinite(base) ? base : 1) * this.toolPower);
  }

  _pointerDown(e) {
    if (e.button !== 0 || !this.car) return;
    this._setPointerFromEvent(e);
    const hit = this._raycastPart();
    if (!hit) return;

    const { part, point } = hit;
    const def = part.def;
    const feel = TOOL_FEEL[this.toolId] || TOOL_FEEL.tweezers;
    const power = this.getPower();
    const ratio = power / def.requiredPower;

    if (ratio < 1) {
      this._feedback({
        type: 'power',
        partId: def.id,
        requiredPower: def.requiredPower,
        power,
        message: `${def.name}에는 힘 ${def.requiredPower} 이상 필요해! (지금 ${Math.round(power)})`,
      });
      this.fx.sparks(point, { color: '#8f9aa6', coolColor: '#e2e8ef', count: 8, speed: 2.2, size: 0.06, life: 0.32 });
      part.shake(0.02, 0.15);
      return;
    }

    const isCrit = this._isCritical(part, point);

    // 압도적 화력이면 한 방 스윕
    if (ratio >= TUNING.sweepRatio) {
      this._sweep(part, point, { isCrit });
      return;
    }

    const mode = part.gesture || feel.gesture;
    this.gesture = {
      partId: def.id,
      mode,
      ratio,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      moved: 0,
      angle: this._angleTo(part, e),
      isCrit,
      toolId: this.toolId,
    };

    this.controls.enabled = false;
    this.renderer.domElement.style.cursor = 'grabbing';

    const tapAmount = TUNING.tapDamage * ratio * (isCrit ? TUNING.critMultiplier : 1);
    this._applyHit(part, point, {
      amount: mode === 'tap' ? tapAmount * 2.6 : tapAmount * 0.35,
      isCrit,
      toolId: this.toolId,
    });
  }

  _pointerMove(e) {
    this._setPointerFromEvent(e);

    if (this.gesture) {
      const g = this.gesture;
      const part = this.car && this.car.getPart(g.partId);
      if (!part || part.detached) {
        this._endGesture();
        return;
      }
      const dx = e.clientX - g.lastX;
      const dy = e.clientY - g.lastY;
      const dist = Math.hypot(dx, dy);
      g.moved += dist;
      g.lastX = e.clientX;
      g.lastY = e.clientY;

      const screenH = this._rect ? this._rect.height : window.innerHeight;
      let amount = 0;

      if (g.mode === 'circular') {
        const angle = this._angleTo(part, e);
        let d = angle - g.angle;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        g.angle = angle;
        amount = (Math.abs(d) / (Math.PI * 2)) * TUNING.circularPerTurn * g.ratio;
      } else if (g.mode === 'line' || g.mode === 'drag') {
        amount = (dist / Math.max(120, screenH)) * TUNING.linePerScreen * g.ratio;
      }

      if (amount > 0) {
        const hit = this._raycastPart();
        const point = hit && hit.part.id === part.id ? hit.point : this._partCenter(part);
        this._applyHit(part, point, { amount, isCrit: g.isCrit, toolId: g.toolId });
      }
      return;
    }

    const now = performance.now();
    if (now - this._lastHoverCheck < 30) return;
    this._lastHoverCheck = now;

    const hit = this._raycastPart();
    const next = hit ? hit.part : null;
    if (this.hovered && this.hovered !== next) this.hovered.setHighlight(false);
    if (next) next.setHighlight(true);
    this.hovered = next;
    this.renderer.domElement.style.cursor = next ? 'grab' : 'default';
  }

  _pointerUp() {
    if (!this.gesture) return;
    const g = this.gesture;
    this._endGesture();

    // 짧게 찍고 뗀 경우 = 한 대 때린 것 (탭 도구는 pointerdown에서 처리됨)
    if (g.moved < 8 && g.mode !== 'tap') {
      const part = this.car && this.car.getPart(g.partId);
      if (part && !part.detached) {
        const amount = TUNING.tapDamage * g.ratio * (g.isCrit ? TUNING.critMultiplier : 1);
        this._applyHit(part, this._partCenter(part), { amount, isCrit: g.isCrit, toolId: g.toolId });
      }
    }
  }

  _endGesture() {
    this.gesture = null;
    this.controls.enabled = true;
    this.renderer.domElement.style.cursor = this.hovered ? 'grab' : 'default';
  }

  _angleTo(part, e) {
    const rect = this._rect || this.renderer.domElement.getBoundingClientRect();
    const p = this._partCenter(part).project(this.camera);
    const cx = (p.x * 0.5 + 0.5) * rect.width + rect.left;
    const cy = (-p.y * 0.5 + 0.5) * rect.height + rect.top;
    return Math.atan2(e.clientY - cy, e.clientX - cx);
  }

  _partCenter(part) {
    const v = new THREE.Vector3();
    const box = new THREE.Box3().setFromObject(part.group);
    box.getCenter(v);
    return v;
  }

  _isCritical(part, point) {
    const wp = part.getWeakpointWorld(new THREE.Vector3());
    const scale = this.car ? this.car.scaleFactor : 1;
    return point.distanceTo(wp) <= 0.20 * scale + 0.06;
  }

  /* ------------------------- 타격 / 파괴 ------------------------- */

  _applyHit(part, point, { amount, isCrit, toolId }) {
    if (!part || part.detached || amount <= 0) return;

    const broke = part.applyDamage(amount * (isCrit ? TUNING.critMultiplier : 1));
    this._toolFX(TOOL_FEEL[toolId] || TOOL_FEEL.tweezers, point, amount);
    this._feedback({
      type: 'hit', partId: part.id, hp: part.hp, maxHp: part.maxHp, isCrit, toolId,
    });

    if (broke) {
      this._detachPart(part, { isCrit, toolId, point });
    } else if (isCrit) {
      this.fx.floatLabel('크리티컬!', point.clone().add(new THREE.Vector3(0, 0.16, 0)), { color: '#ffd166', life: 0.8 });
    }
  }

  _toolFX(feel, point, amount) {
    const scale = this.car ? this.car.scaleFactor : 1;
    const strength = Math.min(2.6, 0.5 + amount / 14);
    switch (feel.gesture) {
      case 'circular':
        this.fx.sparks(point, { color: '#d9dee4', coolColor: '#ffd28a', count: Math.round(6 + strength * 5), speed: 2.6, size: 0.055, life: 0.35 });
        break;
      case 'line':
        this.fx.cutSparks(point, new THREE.Vector3(0, 0.6, 1).normalize(), { amount: strength });
        break;
      case 'drag':
        this.fx.sparks(point, { color: '#ffb06b', coolColor: '#fff0c2', count: 8, speed: 2.0, size: 0.05, life: 0.4 });
        break;
      case 'hold':
        this.fx.sparks(point, { color: '#ffc46b', coolColor: '#fff6d6', count: Math.round(5 + strength * 4), speed: 3.0, size: 0.06, life: 0.42 });
        if (amount > 6) this.fx.shakeCamera(0.03 * scale, 0.12);
        break;
      case 'tap':
      default:
        this.fx.sparks(point, { color: '#ffcf7a', coolColor: '#ffffff', count: 14, speed: 4.2, size: 0.08, life: 0.5 });
        this.fx.shockwave(point, { color: feel.color, maxRadius: 1.6 * scale, life: 0.4 });
        this.fx.shakeCamera(0.08 * scale, 0.2);
        break;
    }
  }

  _detachPart(part, { isCrit = false, toolId = null, point = null, silent = false } = {}) {
    if (!this.car || part.detached) return null;
    const def = part.def;
    const worldPos = part.group.getWorldPosition(new THREE.Vector3());
    const center = this._partCenter(part);
    const scale = this.car.scaleFactor;
    const feel = TOOL_FEEL[toolId] || TOOL_FEEL.tweezers;

    this.car.detachPart(def.id);
    this.car.detachTo(this.scene, def.id);

    const weightFactor = Math.max(0.35, 1 - def.weightKg / 100);
    const impulse = new THREE.Vector3(
      (Math.random() - 0.5) * 1.6 + (feel.gesture === 'tap' ? 1.6 : 0.5),
      0.7 + weightFactor * 1.5,
      (Math.random() - 0.5) * 1.6,
    );
    this.fx.launchDebris(part.group, { impulse, spin: 5 + weightFactor * 10 });
    this.fx.dust(worldPos, { count: Math.round(6 + def.weightKg * 0.4), size: 0.16 * scale });

    if (def.weightKg >= 10 || feel.gesture === 'tap') {
      this.fx.shockwave(worldPos, { color: '#c9b28a', maxRadius: 2.2 * scale, life: 0.45 });
      this.fx.shakeCamera(0.1 * scale, 0.26);
    }

    const rarityColor = RARITY_COLOR[def.rarity] || RARITY_COLOR.common;
    this.fx.floatLabel(
      `${def.name} · ${def.weightKg}kg`,
      center.clone().add(new THREE.Vector3(0, 0.3 * scale, 0)),
      { color: isCrit ? '#ffd166' : rarityColor, life: 1.6 },
    );

    const screenPos = this._toScreen(center);
    const payload = {
      // --- 뮤즈 계약 필수 필드 ---
      partId: def.id,
      material: def.material,
      weightKg: def.weightKg,
      rarity: def.rarity,
      screenPos,
      // --- 연출/로그용 부가 필드 ---
      name: def.name,
      isCrit,
      toolId,
      power: this.getPower(),
      at: Date.now(),
    };

    if (!silent) {
      bus.emit('part:detached', payload);
      this._listeners.forEach((cb) => {
        try {
          cb(payload);
        } catch (err) {
          console.error('[ScrapScene] onPartDetached 콜백 오류', err);
        }
      });
    }

    this._feedback({
      type: 'detached', partId: def.id, material: def.material, rarity: def.rarity,
      weightKg: def.weightKg, isCrit,
      materialLabel: MATERIALS[def.material]?.name || def.material,
    });

    if (this.hovered === part) this.hovered = null;
    return payload;
  }

  _sweep(part, point, { isCrit }) {
    const family = part.family;
    const victims = this.car.getAliveParts().filter((p) => p.family === family);
    const ordered = [part, ...victims.filter((p) => p !== part)];
    const feel = TOOL_FEEL[this.toolId] || TOOL_FEEL.tweezers;

    this.fx.shockwave(point, { color: feel.color, maxRadius: 3.4, life: 0.5 });
    this.fx.shakeCamera(0.18, 0.3);

    ordered.forEach((victim, i) => {
      this._delayed.push({
        at: this._elapsed + i * 0.06,
        fn: () => {
          if (victim.detached) return;
          victim.applyDamage(victim.maxHp);
          this._detachPart(victim, { isCrit, toolId: this.toolId, point });
        },
      });
    });

    this._feedback({ type: 'sweep', family, count: ordered.length, toolId: this.toolId });
  }

  _toScreen(worldPos) {
    const rect = this._rect || this.renderer.domElement.getBoundingClientRect();
    const p = worldPos.clone().project(this.camera);
    return {
      x: (p.x * 0.5 + 0.5) * rect.width,
      y: (-p.y * 0.5 + 0.5) * rect.height,
    };
  }

  /* ------------------------- 공개 API ------------------------- */

  /** 차량 스폰(tier: 0~4, rareKind: 'oldcar'|'tank'|null) */
  spawnCar(tier = this.currentTier, rareKind = null) {
    this._delayed.length = 0;
    if (this.car) {
      this.car.dispose();
      this.car = null;
    }
    if (this.fx) this.fx.clear();
    if (this.hovered) this.hovered.setHighlight(false);
    this.hovered = null;

    const car = new CarModel({ tier, rareKind });
    car.group.position.set(0, 0.02, 0);
    this.scene.add(car.group);
    this.car = car;
    this.currentTier = car.tier;
    this.currentRareKind = car.rareKind;

    const s = car.scaleFactor;
    this.controls.target.set(0, 0.85 * s, 0);
    this.camera.position.copy(CAMERA_BASE).multiplyScalar(0.55 + 0.45 * s);
    this.controls.update();

    this.fx.dust(new THREE.Vector3(0, 0.1, 0), { count: 16, size: 0.22, life: 1.1 });
    return car;
  }

  /** @deprecated 별칭 */
  resetCar(tier) {
    return this.spawnCar(tier);
  }

  /** 도구 교체 */
  setTool(toolId) {
    if (!TOOL_MAP[toolId]) {
      console.warn(`[ScrapScene] 알 수 없는 도구: ${toolId}`);
      return this.toolId;
    }
    this.toolId = toolId;
    this._feedback({ type: 'tool', toolId, hint: TOOL_FEEL[toolId]?.hint });
    return this.toolId;
  }

  /** 스킬 보너스 등 추가 파괴력 배율 */
  setToolPower(mult = 1) {
    this.toolPower = Math.max(0.1, Number(mult) || 1);
    return this.toolPower;
  }

  /** 부품 탈거 구독(부가). 해제 함수 반환 */
  onPartDetached(cb) {
    if (typeof cb !== 'function') return () => {};
    this._listeners.add(cb);
    return () => this._listeners.delete(cb);
  }

  /** 피드백(타격/힘부족/탈거/스윕) 구독 — HUD용 */
  onFeedback(cb) {
    if (typeof cb !== 'function') return () => {};
    this._feedbackListeners.add(cb);
    return () => this._feedbackListeners.delete(cb);
  }

  _feedback(payload) {
    this._feedbackListeners.forEach((cb) => {
      try {
        cb(payload);
      } catch (err) {
        console.error('[ScrapScene] onFeedback 콜백 오류', err);
      }
    });
  }

  /** HUD용 상태 스냅샷 */
  getState() {
    const parts = this.getParts();
    return {
      tier: this.currentTier,
      toolId: this.toolId,
      power: this.getPower(),
      detachedWeightKg: Number(parts.filter((p) => p.detached).reduce((s, p) => s + p.weightKg, 0).toFixed(2)),
      totalWeightKg: Number(parts.reduce((s, p) => s + p.weightKg, 0).toFixed(2)),
      remaining: parts.filter((p) => !p.detached).length,
    };
  }

  getParts() {
    if (!this.car) return [];
    return this.car.getParts().map((p) => ({
      id: p.id,
      name: p.def.name,
      material: p.def.material,
      rarity: p.def.rarity,
      weightKg: p.def.weightKg,
      requiredPower: p.def.requiredPower,
      hp: p.hp,
      maxHp: p.maxHp,
      detached: p.detached,
    }));
  }

  setAutoOrbit(on) {
    this.controls.autoRotate = Boolean(on);
    this.controls.autoRotateSpeed = 0.6;
  }

  /* ------------------------- 루프 ------------------------- */

  start() {
    if (this._raf) return;
    this._clock = new THREE.Clock();
    const loop = () => {
      if (this._destroyed) return;
      this._raf = requestAnimationFrame(loop);
      this._tick();
    };
    this._raf = requestAnimationFrame(loop);
  }

  stop() {
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = null;
  }

  _tick() {
    const dt = Math.min(0.05, this._clock.getDelta());
    this._elapsed += dt;

    // 지연 실행(스윕 연쇄)
    if (this._delayed.length) {
      const due = [];
      for (let i = this._delayed.length - 1; i >= 0; i -= 1) {
        if (this._delayed[i].at <= this._elapsed) due.push(...this._delayed.splice(i, 1));
      }
      due.forEach((d) => d.fn());
    }

    // 홀드 제스처: 누르고 있는 동안 계속 긁는다
    if (this.gesture && this.gesture.mode === 'hold' && this.car) {
      const part = this.car.getPart(this.gesture.partId);
      if (part && !part.detached) {
        const amount = TUNING.holdRatePerSec * this.gesture.ratio * dt;
        const point = this._partCenter(part);
        part.applyDamage(amount * (this.gesture.isCrit ? TUNING.critMultiplier : 1));
        if (this._elapsed - (this._holdFxAt || 0) > 0.07) {
          this._holdFxAt = this._elapsed;
          this.fx.sparks(point, {
            color: (TOOL_FEEL[this.gesture.toolId] || TOOL_FEEL.tweezers).color,
            coolColor: '#fff6d6',
            count: 6,
            speed: 3.2,
            size: 0.055,
            life: 0.4,
            dir: new THREE.Vector3(0, 0.4, 0.2),
          });
        }
        this._feedback({ type: 'hit', partId: part.id, hp: part.hp, maxHp: part.maxHp, toolId: this.gesture.toolId });
        if (part.hp <= 0) {
          const toolId = this.gesture.toolId;
          this._endGesture();
          this._detachPart(part, { isCrit: false, toolId, point });
        }
      } else {
        this._endGesture();
      }
    }

    if (this.car) this.car.update(dt, this._elapsed);

    if (this.fireLight) {
      const f = 0.75 + Math.sin(this._elapsed * 9.3) * 0.12 + Math.sin(this._elapsed * 21.7) * 0.08 + Math.random() * 0.1;
      this.fireLight.intensity = this._fireBase * f;
      if (this._fireMesh) this._fireMesh.scale.setScalar(0.9 + f * 0.15);
    }

    this.controls.update();
    this.fx.update(dt);
    this.fx.applyShake(this.camera, dt);

    this.renderer.render(this.scene, this.camera);
  }

  resize() {
    if (!this.renderer) return;
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  dispose() {
    this._destroyed = true;
    this.stop();

    const canvas = this.renderer && this.renderer.domElement;
    if (canvas) {
      canvas.removeEventListener('pointerdown', this._onPointerDown);
      canvas.removeEventListener('pointermove', this._onPointerMove);
      canvas.removeEventListener('contextmenu', this._onContextMenu);
    }
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerUp);
    window.removeEventListener('resize', this._resize);
    if (this._ro) this._ro.disconnect();

    this._listeners.clear();
    this._feedbackListeners.clear();

    if (this.fx) this.fx.dispose();
    if (this.car) this.car.dispose();
    if (this.controls) this.controls.dispose();

    this.scene.traverse((o) => {
      if (o.isMesh || o.isPoints || o.isSprite) {
        o.geometry && o.geometry.dispose && o.geometry.dispose();
        const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
        mats.forEach((m) => {
          if (!m) return;
          if (m.map && m.map !== this.skyTexture) m.map.dispose();
          m.dispose();
        });
      }
    });
    if (this.skyTexture) this.skyTexture.dispose();
    if (this.signTexture) this.signTexture.dispose();

    if (this.renderer) {
      this.renderer.dispose();
      if (canvas && canvas.parentNode) canvas.parentNode.removeChild(canvas);
    }
  }
}

export default ScrapScene;
