/**
 * 1인칭 개노가다 — 최종 스펙.
 *
 * 무한한 자동차가 있는 폐차장에서 손톱깎이 하나로 부품을 하나하나 갈아 판다.
 *  - 마우스로 간 부분만 실제로 갈린다 (Canvas alphaMap 구멍 + 16×16 셀 그리드)
 *  - 지지(앵커)가 단절되면 부품/조각이 물리로 떨어진다 (BFS 판정, cut.js)
 *  - E=갈기/잡기 모드 전환 (두 시스템 완전 분리). 좌클릭=왼손, 우클릭=오른손
 *  - 갈기: 간 궤적만 긁힌 자국→구멍, 지지 약해지면 그쪽으로 휘다 떨어진다
 *  - 잡기: 느슨해진 부품 양손 뜯기, 떨어진 부품 들기, 가방은 실물 수납
 *  - F=가방 메기/내려놓기, G=저울 판매/창고 보관 확정, Tab=장부
 *
 * 경제·스킬맵·저장은 기존 src/game 엔진 재활용. 차는 슬롯마다 무한 입고.
 */

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GameEngine } from '../game/engine.js';
import { bus } from '../shared/events.js';
import { MATERIALS } from '../shared/constants.js';
import { CarModel } from '../scene/CarModel.js';
import { mountUi } from '../ui/app.js';
import { formatKg, formatWon } from '../ui/viewmodel.js';
import { buildYard } from './world.js';
import { PlayerController } from './player.js';
import { ToolViewmodel } from './viewmodel.js';
import { SoundEngine } from './sound.js';
import { DestructionFX } from '../scene/DestructionFX.js';
import { buildBagMesh, BAG_MOUTH_HEIGHT } from './bag.js';
import { createDropBody, stepDrop } from './logic.js';
import {
  CUT_GRID,
  analyzeSupport,
  applyCut,
  applyRip,
  bagEmpty,
  bagInsert,
  bagVolume,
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
  scratchStyle,
  supportBend,
  toggleMode,
} from './cut.js';

const REACH = 3.6;
const MATERIAL_COLOR = {
  iron: 0x8a8f96, copper: 0xb87333, aluminum: 0xc9ced4,
  catalyst: 0xd8c26a, titanium: 0x9fb4c7, platinum: 0xe8e8f2,
};

/** 작업 먼지/불꽃 파티클 풀 */
class Particles {
  constructor(scene, count = 240) {
    this.positions = new Float32Array(count * 3).fill(-50);
    this.velocities = new Float32Array(count * 3);
    this.colors = new Float32Array(count * 3);
    this.life = new Float32Array(count);
    this.cursor = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 0.05, vertexColors: true, transparent: true, opacity: 0.95,
      depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  burst(at, n = 3, spread = 0.9, spark = false) {
    for (let i = 0; i < n; i += 1) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % this.life.length;
      this.positions.set([at.x, at.y, at.z], idx * 3);
      const speed = spark ? 1.6 : 1;
      this.velocities.set([
        (Math.random() - 0.5) * spread * speed,
        Math.random() * 0.9 * speed,
        (Math.random() - 0.5) * spread * speed,
      ], idx * 3);
      // 불꽃은 주황-노랑, 금속 가루는 밝은 회색
      if (spark && Math.random() < 0.65) {
        this.colors.set([1, 0.45 + Math.random() * 0.4, 0.08], idx * 3);
      } else {
        const v = 0.75 + Math.random() * 0.25;
        this.colors.set([v, v, v * 0.95], idx * 3);
      }
      this.life[idx] = 0.35 + Math.random() * 0.4;
    }
    this.points.geometry.attributes.color.needsUpdate = true;
  }

  update(dt) {
    for (let i = 0; i < this.life.length; i += 1) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const j = i * 3;
      if (this.life[i] <= 0) {
        this.positions[j + 1] = -50;
        continue;
      }
      this.velocities[j + 1] -= 5.5 * dt;
      this.positions[j] += this.velocities[j] * dt;
      this.positions[j + 1] += this.velocities[j + 1] * dt;
      this.positions[j + 2] += this.velocities[j + 2] * dt;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}

export function startFpGame() {
  const $ = (id) => document.querySelector(id);
  const container = $('#game');
  const engine = new GameEngine({ storage: window.localStorage });

  /* ---------- 렌더러/씬 ---------- */
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  // 금속 재질이 검게 죽지 않게 환경 반사광을 넣는다
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
  const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.05, 160);
  scene.add(camera);
  const yard = buildYard(scene);
  const particles = new Particles(scene);

  /* 양손 뷰모델(손톱깎이→상위 도구) + 임팩트 FX + 절차생성 사운드 */
  const viewmodel = new ToolViewmodel(camera, { hands: ['left', 'right'] });
  const audio = new SoundEngine();
  const fx = new DestructionFX(scene, camera, { groundY: 0 });
  // 손/도구가 해질녘 조명에서 묻히지 않게 카메라에 붙인 약한 필 라이트
  const handLight = new THREE.PointLight(0xffdfb8, 0.5, 2.5, 2);
  handLight.position.set(0.15, 0.25, 0.15);
  camera.add(handLight);

  const player = new PlayerController(camera, renderer.domElement, {
    colliders: yard.colliders,
    bounds: yard.bounds,
  });

  /* ---------- 상태 ---------- */
  const carVisuals = new Map(); // carId -> {car, model, slot, cutStates, alpha}
  const slotVisual = new Map(); // slot -> carId
  const drops = []; // {id, group, body, data, baseWeightKg, cutState, alpha, heldBy:Set}
  let mode = 'grip'; // 'grip' 잡기 | 'grind' 갈기 (E 전환, 완전 분리)
  const bag = createBag();
  const bagMesh = buildBagMesh();
  let bagState = 'ground'; // ground | held | worn
  bagMesh.group.position.set(3.4, 0, 3.2);
  bagMesh.group.rotation.y = -0.6;
  scene.add(bagMesh.group);
  bagMesh.refreshContents(bag);

  const hands = {
    left: { name: 'left', label: '왼손', button: 0, mode: 'idle', target: null, offset: { x: 0, y: 0 }, lastUv: null },
    right: { name: 'right', label: '오른손', button: 2, mode: 'idle', target: null, offset: { x: 0, y: 0 }, lastUv: null },
  };
  let aimed = null; // {type:'part'|'drop'|'bag'|'npc', ...}
  let rip = null; // {carId, partId, state}
  let started = false;
  let menuOpen = false;
  let dropSeq = 0;
  const contactMarker = new THREE.Mesh(
    new THREE.RingGeometry(0.035, 0.055, 20),
    new THREE.MeshBasicMaterial({ color: 0xffc34d, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.95 }),
  );
  contactMarker.visible = false;
  contactMarker.renderOrder = 10;
  scene.add(contactMarker);
  let grindShake = 0;
  let stepAccum = 0;
  let lastWalked = 0;
  const raycaster = new THREE.Raycaster();
  raycaster.far = 9;

  /* ---------- HUD ---------- */
  const el = {
    money: $('#hud-money'), debt: $('#hud-debt'), tool: $('#hud-tool'),
    prompt: $('#prompt'), gauge: $('#gauge'), gaugeLabel: $('#gauge-label'),
    gaugeFill: $('#gauge-fill'), toast: $('#toast'),
    start: $('#start-overlay'), menu: $('#menu'), crosshair: $('#crosshair'),
    handLeft: $('#hand-left'), handRight: $('#hand-right'),
    cursorLeft: $('#cursor-left'), cursorRight: $('#cursor-right'),
    modeBadge: $('#mode-badge'),
    bagHud: $('#bag-hud'), sound: $('#sound-toggle'),
  };
  let toastTimer = null;
  function toast(message, ms = 3400) {
    el.toast.textContent = message;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), ms);
  }

  function refreshSoundButton() {
    if (!el.sound) return;
    el.sound.textContent = audio.muted ? '🔇' : '🔊';
    el.sound.title = audio.muted ? '소리 켜기 (M)' : '소리 끄기 (M)';
    el.sound.classList.toggle('muted', audio.muted);
  }
  refreshSoundButton();
  if (el.sound) {
    el.sound.addEventListener('click', (e) => {
      e.stopPropagation();
      audio.unlock();
      audio.toggleMuted();
      refreshSoundButton();
      toast(audio.muted ? '🔇 소리 꺼짐 (M)' : '🔊 소리 켜짐', 1400);
    });
  }
  function ensureAudio() {
    if (audio.unlock()) refreshSoundButton();
  }
  window.addEventListener('pointerdown', ensureAudio, { passive: true });
  window.addEventListener('keydown', ensureAudio);

  function handText(hand) {
    switch (hand.mode) {
      case 'cut': return `✂️ ${hand.target.data.name} 가는 중`;
      case 'grip': return `✊ ${hand.target.data.name} 잡음`;
      case 'grip-drop': return `✊ ${hand.target.data.name} 잡음 (다른 손 필요)`;
      case 'hold': return `🤲 ${hand.target.data.name} (${formatKg(hand.target.data.weightKg)})`;
      case 'bag': return `🎒 가방 (${formatKg(bagWeight(bag))})`;
      case 'grip-bag': return '✊ 가방 잡음 (다른 손 필요)';
      default: return '비어 있음';
    }
  }

  function refreshHud() {
    const s = engine.state;
    el.money.textContent = `💰 ${formatWon(s.money)}`;
    el.debt.textContent = `빚 ${formatWon(s.debtRemaining)} · 완파 ${s.carsDestroyed ?? 0}대`;
    el.tool.textContent = `✂️ ${engine.tool.name} (힘 ${engine.stats().power.toFixed(2)}) · 창고 ${formatKg(Object.values(s.inventory).reduce((a, b) => a + b, 0))}/${formatKg(s.warehouseCapacityKg)}`;
    el.modeBadge.textContent = mode === 'grind'
      ? '✂️ 갈기 모드 (E: 잡기로 전환)'
      : '✊ 잡기 모드 (E: 갈기로 전환)';
    el.modeBadge.className = `hud-box mode-${mode}`;
    el.handLeft.textContent = `🖐 왼손: ${handText(hands.left)}`;
    el.handRight.textContent = `🖐 오른손: ${handText(hands.right)}`;
    const bagWhere = bagState === 'worn' ? '메고 있음' : bagState === 'held' ? '손에 듦' : '바닥';
    el.bagHud.innerHTML = `🎒 가방 (${bagWhere}) ${formatKg(bagWeight(bag))} · 부피 ${Math.round(bagVolume(bag))}/${bag.capacityVolume}`
      + (bag.items.length
        ? bag.items.map((i) => `<div>· ${i.name} ${formatKg(i.weightKg)}</div>`).join('')
        : '<div class="muted">비어 있음 — 내려놓고 부품을 입구에 넣어라</div>');
    // 짐 무게 속도 페널티
    let load = bagState === 'worn' ? bagWeight(bag) : 0;
    for (const hand of Object.values(hands)) {
      if (hand.mode === 'hold') load += hand.target.data.weightKg / hand.target.heldBy.size;
      if (hand.mode === 'bag') load += bagWeight(bag);
    }
    player.speedFactor = Math.max(0.38, 1 - (load / 95) * 0.6);
  }

  /* ---------- 절단 시각: 긁힌 자국 → 실제 구멍 ---------- */
  function makeAlpha(instance) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(canvas);
    // 긁힌 자국 캔버스: 검은 바탕에 밝은 금속 노출선이 궤적대로 남는다
    const scratchCanvas = document.createElement('canvas');
    scratchCanvas.width = scratchCanvas.height = 256;
    const scratchCtx = scratchCanvas.getContext('2d');
    scratchCtx.fillStyle = '#000';
    scratchCtx.fillRect(0, 0, 256, 256);
    const scratchTex = new THREE.CanvasTexture(scratchCanvas);
    for (const m of instance.materials) {
      if (!m || !m.isMeshStandardMaterial) continue;
      m.alphaMap = tex;
      m.alphaTest = 0.45; // 다 간 부분은 완전히 뚫려 뒤가 비친다
      m.side = THREE.DoubleSide;
      m.emissiveMap = scratchTex;
      m.emissive = new THREE.Color(0xdfe6ee);
      m.emissiveIntensity = 0.85;
      m.needsUpdate = true;
    }
    return { canvas, ctx, tex, scratchCanvas, scratchCtx, scratchTex };
  }

  /**
   * 한 번의 갈기 궤적: 긁힌 자국(밝은 선, 깊을수록 넓고 밝음)을 남기고,
   * alpha를 깊이만큼 깎아 결국 완전히 뚫린 구멍이 된다.
   */
  function stampGrind(alpha, fromUv, toUv, radiusCells, depthRatio) {
    const style = scratchStyle(depthRatio);
    const x1 = fromUv.x * 256; const y1 = (1 - fromUv.y) * 256;
    const x2 = toUv.x * 256; const y2 = (1 - toUv.y) * 256;
    // 긁힌 자국: 어두운 홈 + 밝은 금속 코어
    const sc = alpha.scratchCtx;
    sc.save();
    sc.lineCap = 'round';
    sc.strokeStyle = 'rgba(40,32,24,0.9)';
    sc.lineWidth = style.widthPx * 1.7;
    sc.beginPath(); sc.moveTo(x1, y1); sc.lineTo(x2, y2); sc.stroke();
    const b = Math.round(140 + style.brightness * 115);
    sc.strokeStyle = `rgba(${b},${b},${Math.min(255, b + 12)},0.95)`;
    sc.lineWidth = style.widthPx;
    sc.beginPath(); sc.moveTo(x1, y1); sc.lineTo(x2, y2); sc.stroke();
    sc.restore();
    alpha.scratchTex.needsUpdate = true;
    // 구멍: 깊이 비율만큼 alpha 제거 (반복하면 완전히 뚫림)
    const { ctx, tex } = alpha;
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.globalAlpha = Math.min(1, 0.25 + depthRatio * 1.6);
    ctx.strokeStyle = 'rgba(0,0,0,1)';
    ctx.lineWidth = Math.max(3, (radiusCells * 2 / CUT_GRID) * 256);
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.restore();
    tex.needsUpdate = true;
  }

  function stampAlphaCells(alpha, cellIndices) {
    const { ctx, tex } = alpha;
    const cellPx = 256 / CUT_GRID;
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0,0,0,1)';
    for (const idx of cellIndices) {
      const x = idx % CUT_GRID;
      const y = Math.floor(idx / CUT_GRID);
      ctx.fillRect(x * cellPx, y * cellPx, cellPx, cellPx);
    }
    ctx.restore();
    tex.needsUpdate = true;
  }

  /* ---------- 차 스폰 (슬롯마다 무한 입고) ---------- */
  function buildCarVisual(car) {
    const slot = car.slot ?? 0;
    const oldId = slotVisual.get(slot);
    if (oldId != null && carVisuals.has(oldId)) {
      const old = carVisuals.get(oldId);
      scene.remove(old.model.root);
      old.model.dispose();
      carVisuals.delete(oldId);
    }
    const model = new CarModel({
      tier: car.tier ?? 0,
      rareKind: car.rareKind,
      partIds: car.parts.map((p) => p.partId),
    });
    const slotDef = yard.carSlots[slot] ?? yard.carSlots[0];
    model.root.position.copy(slotDef.pos);
    model.root.rotation.y = slotDef.rotY;
    scene.add(model.root);
    const cutStates = new Map();
    const alpha = new Map();
    for (const instance of model.getParts()) {
      const data = car.parts.find((p) => p.partId === instance.id);
      const state = createCutState(data);
      state.supportRatio = 1;
      state.loose = false;
      state.bend = supportBend(state);
      cutStates.set(instance.id, state);
      alpha.set(instance.id, makeAlpha(instance));
    }
    carVisuals.set(car.id, { car, model, slot, cutStates, alpha });
    slotVisual.set(slot, car.id);
    refreshHud();
  }

  bus.on('car:spawned', (e) => {
    const car = engine.cars.find((c) => c.id === e.id) ?? e;
    const slot = car.slot ?? 0;
    if (slotVisual.has(slot) && started) {
      // 완파 직후: 떨어진 부품 주울 시간을 주고 새 차 입고
      setTimeout(() => {
        buildCarVisual(car);
        toast(e.rare ? `✨ 희귀차 입고: ${e.name}!` : `🚗 새 차 입고: ${e.name} (무한 공급)`);
      }, 2400);
    } else {
      buildCarVisual(car);
    }
  });
  bus.on('car:destroyed', (e) => {
    toast(`🎉 ${e.name} 완파! (총 ${e.carsDestroyed}대, 스킬포인트 +${e.bonusSkillPoints}) 새 차가 들어온다`, 4200);
  });
  bus.on('prestige', () => {
    queueMicrotask(() => {
      for (const vis of carVisuals.values()) {
        scene.remove(vis.model.root);
        vis.model.dispose();
      }
      carVisuals.clear();
      slotVisual.clear();
      cancelHandActions();
      for (let slot = 1; slot < yard.carSlots.length; slot += 1) {
        engine.spawnCar(null, new Date(), { slot });
      }
      refreshHud();
    });
  });
  bus.on('tool:changed', refreshHud);
  bus.on('money:changed', refreshHud);
  bus.on('scrap:changed', refreshHud);

  /* ---------- Tab 장부 / 오프라인 ---------- */
  const ui = mountUi($('#menu-ui'), engine, { onToolChanged: () => refreshHud() });
  function cancelHandActions() {
    for (const hand of Object.values(hands)) {
      if (hand.mode === 'cut' || hand.mode === 'grip' || hand.mode === 'grip-drop' || hand.mode === 'grip-bag') {
        hand.mode = 'idle';
        hand.target = null;
        hand.lastUv = null;
      }
    }
    rip = null;
    updateLookFreeze();
  }

  function setMenu(open) {
    menuOpen = open;
    if (open) cancelHandActions();
    el.menu.classList.toggle('open', open);
    if (open) {
      ui.render();
      player.unlock();
    } else if (started) {
      player.lock();
    }
  }
  const offline = engine.applyOffline();
  for (let slot = 0; slot < yard.carSlots.length; slot += 1) {
    engine.spawnCar(null, new Date(), { slot });
  }
  if (offline.earned > 0) toast(`🤖 자리 비운 동안 자동화 수익 +${formatWon(offline.earned)}`);
  setInterval(() => {
    if (engine.tick(1).producedKg > 0) refreshHud();
  }, 1000);

  /* ---------- 조준 ---------- */
  function raycastAim(offsetX = 0, offsetY = 0) {
    const ndc = new THREE.Vector2(
      (offsetX / window.innerWidth) * 2,
      -(offsetY / window.innerHeight) * 2,
    );
    raycaster.setFromCamera(ndc, camera);
    const targets = [];
    for (const vis of carVisuals.values()) {
      for (const instance of vis.model.getAliveParts()) targets.push(instance.group);
    }
    // 떨어진 부품: 잡기 모드에서는 바닥 것만, 갈기 모드에서는 손에 든 것도 다시 갈 수 있다
    for (const drop of drops) {
      if (drop.heldBy.size === 0 || mode === 'grind') targets.push(drop.group);
    }
    if (bagState === 'ground') targets.push(bagMesh.group);
    targets.push(yard.npcGroup);
    const hits = raycaster.intersectObjects(targets, true);
    for (const hit of hits) {
      if (hit.distance > REACH) break;
      // 떨어진 부품을 먼저 판정한다. (예전 버그: 분리된 부품을 조준하면
      // 다른 차의 같은 partId 부품으로 매칭돼 허공 뜯기가 됐다)
      let node = hit.object;
      while (node && node.userData.dropId === undefined && node !== bagMesh.group && node !== yard.npcGroup) {
        node = node.parent;
      }
      if (node?.userData.dropId !== undefined) {
        const drop = drops.find((d) => d.id === node.userData.dropId);
        if (drop) return { type: 'drop', drop, data: drop.data, point: hit.point, uv: hit.uv ?? null, distance: hit.distance };
        continue;
      }
      if (node === bagMesh.group) return { type: 'bag', point: hit.point, distance: hit.distance };
      if (node === yard.npcGroup) return { type: 'npc', point: hit.point, distance: hit.distance };
      // 차 부품: 히트 오브젝트가 실제로 그 차 모델 안에 있을 때만 인정
      for (const vis of carVisuals.values()) {
        let n = hit.object;
        let inside = false;
        while (n) { if (n === vis.model.root) { inside = true; break; } n = n.parent; }
        if (!inside) continue;
        const instance = vis.model.findPartByObject(hit.object);
        if (instance && !instance.detached) {
          const data = vis.car.parts.find((pp) => pp.partId === instance.id);
          if (data && !data.detached) {
            return {
              type: 'part', carId: vis.car.id, vis, instance, data,
              point: hit.point, uv: hit.uv ?? null, distance: hit.distance,
            };
          }
        }
      }
    }
    return null;
  }

  function stationDistance(id) {
    const station = yard.stations[id];
    return Math.hypot(player.pos.x - station.pos.x, player.pos.z - station.pos.z);
  }

  /* ---------- 떨어진 부품/조각 ---------- */
  function registerDrop(group, data, { cutState = null, alpha = null, velocity = null } = {}) {
    const worldPos = new THREE.Vector3();
    group.getWorldPosition(worldPos);
    const size = new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3());
    const radius = THREE.MathUtils.clamp(size.length() / 2.6, 0.14, 0.55);
    dropSeq += 1;
    group.userData.dropId = dropSeq;
    const body = createDropBody({
      position: { x: worldPos.x, y: worldPos.y, z: worldPos.z },
      velocity: velocity ?? { x: 0, y: 0.2, z: 0 },
      radius,
    });
    body.rot = { x: group.rotation.x, y: group.rotation.y, z: group.rotation.z };
    if (cutState) cutState.free = true; // 떨어진 부품은 차체 앵커 없음 → 재절단 시 조각 분리
    const drop = {
      id: dropSeq, group, body, data,
      baseWeightKg: data.weightKg, cutState, alpha, heldBy: new Set(),
    };
    drops.push(drop);
    return drop;
  }

  function spawnChunk(fromPos, data, fraction) {
    const weightKg = Math.max(0.1, Math.round(data.weightKg * fraction * 10) / 10);
    const size = Math.min(0.55, 0.18 + Math.cbrt(weightKg) * 0.13);
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(size, size * 0.45, size * 0.8),
      new THREE.MeshStandardMaterial({
        color: MATERIAL_COLOR[data.material] ?? 0x8a8f96, roughness: 0.55, metalness: 0.65,
      }),
    );
    mesh.castShadow = true;
    mesh.position.copy(fromPos);
    mesh.rotation.set(Math.random(), Math.random() * 3, Math.random());
    scene.add(mesh);
    const chunkData = {
      partId: `${data.partId}-chunk`, name: `${data.name} 조각`,
      material: data.material, weightKg, rarity: data.rarity,
    };
    const drop = registerDrop(mesh, chunkData, {
      cutState: createCutState({ partId: data.partId, requiredPower: data.requiredPower ?? 1 }),
      velocity: { x: (Math.random() - 0.5) * 0.7, y: 0.3, z: (Math.random() - 0.5) * 0.7 },
    });
    toast(`툭! ${chunkData.name} 떨어졌다 (${formatKg(weightKg)})`, 2000);
    return drop;
  }

  function removeDrop(drop) {
    scene.remove(drop.group);
    drops.splice(drops.indexOf(drop), 1);
  }

  /* 부품이 차에서 분리된다. intoHands면 양손으로 받아 든다. */
  function detachPart(vis, instance, data, fraction, { intoHands = false } = {}) {
    const detached = engine.detachPartPhysical(data.partId, {
      carId: vis.car.id,
      weightKg: data.weightKg * fraction,
    });
    if (!detached) return null;
    vis.model.detachPart(data.partId);
    vis.model.detachTo(scene, data.partId);
    const cutState = vis.cutStates.get(data.partId);
    const alpha = vis.alpha.get(data.partId);
    const worldPos = new THREE.Vector3();
    instance.group.getWorldPosition(worldPos);
    // 분리 임팩트: 금속 파열음 + 스파크 + 먼지 + 셰이크
    audio.metalSnap(detached.weightKg);
    fx.sparks(worldPos, {
      count: 16 + Math.floor(Math.min(40, detached.weightKg * 0.5)),
      speed: 3.2 + Math.min(3, detached.weightKg / 40),
      size: 0.055, life: 0.45,
    });
    fx.dust(worldPos, { count: 8 + Math.floor(Math.min(18, detached.weightKg / 8)), size: 0.16, life: 1.0 });
    if (detached.weightKg >= 20) {
      fx.shockwave(new THREE.Vector3(worldPos.x, 0.08, worldPos.z), {
        maxRadius: 1.1 + Math.min(2.2, detached.weightKg / 60), life: 0.5,
      });
    }
    fx.shakeCamera(Math.min(0.16, 0.045 + detached.weightKg / 420), 0.26);
    for (const hand of Object.values(hands)) {
      if (hand.mode === 'grip' || hand.mode === 'cut') viewmodel.kick(0.05, hand.name);
    }
    const outward = new THREE.Vector3(worldPos.x - vis.model.root.position.x, 0, worldPos.z - vis.model.root.position.z);
    if (outward.lengthSq() < 0.01) outward.set(0, 0, 1);
    outward.normalize();
    const drop = registerDrop(instance.group, {
      partId: detached.partId, name: detached.name, material: detached.material,
      weightKg: detached.weightKg, rarity: detached.rarity,
      requiredPower: data.requiredPower,
    }, {
      cutState, alpha,
      velocity: { x: outward.x * 0.7, y: 0.3, z: outward.z * 0.7 },
    });
    // 이 부품을 잡고/갈던 손 정리
    const gripping = Object.values(hands).filter(
      (h) => (h.mode === 'grip' || h.mode === 'cut') && h.target?.data?.partId === data.partId && h.target?.carId === vis.car.id,
    );
    const gripHands = gripping.filter((h) => h.mode === 'grip');
    for (const hand of gripping) {
      hand.mode = 'idle';
      hand.target = null;
      hand.lastUv = null;
    }
    rip = null;
    if (detached.weightKg <= 45 && gripping.length >= 2 && (intoHands || gripHands.length >= 1)) {
      for (const hand of gripping.slice(0, 2)) {
        hand.mode = 'hold';
        hand.target = drop;
        drop.heldBy.add(hand.name);
      }
      drop.body.resting = true;
      toast(`💪 ${detached.name} 뜯어냈다! 양손에 들었다 (${formatKg(detached.weightKg)})`, 3000);
    } else if (gripHands.length >= 1 && detached.weightKg <= 14) {
      const hand = gripHands[0];
      hand.mode = 'hold';
      hand.target = drop;
      drop.heldBy.add(hand.name);
      drop.body.resting = true;
      toast(`✊ ${detached.name} 떨어지는 걸 잡았다 (${formatKg(detached.weightKg)})`, 2600);
    } else {
      toast(`툭! ${detached.name} 떨어졌다 (${formatKg(detached.weightKg)}) — 손으로 잡아 들어라`, 3000);
    }
    updateLookFreeze();
    refreshHud();
    return drop;
  }

  function updateLookFreeze() {
    player.lookFrozen = Object.values(hands).some((h) => h.mode === 'cut' || h.mode === 'grip');
  }

  /* ---------- 절단 처리 ---------- */
  function handleCutResult(target, result) {
    const { data } = target;
    if (target.type === 'part') {
      const state = target.vis.cutStates.get(data.partId);
      state.supportRatio = result.supportRatio;
      state.loose = result.loose;
      state.bend = supportBend(state); // 지지 분포 → 휘어짐 자세
      const worldPos = new THREE.Vector3();
      target.instance.group.getWorldPosition(worldPos);
      for (const chunk of result.chunks) {
        stampAlphaCells(target.vis.alpha.get(data.partId), chunk.cellIndices);
        spawnChunk(worldPos, data, chunk.fraction);
      }
      if (result.chunks.length) {
        fx.dust(worldPos, { count: 4, size: 0.12, life: 0.7, color: '#9a7452' });
        audio.thud(Math.min(30, data.weightKg * 0.3));
      }
      if (result.shouldFall || result.consumed) {
        detachPart(target.vis, target.instance, data, Math.max(0.08, result.mainFraction));
      } else if (result.loose) {
        // 느슨해짐은 프롬프트/게이지로 표시
      }
    } else if (target.type === 'drop') {
      const drop = target.drop;
      const worldPos = drop.group.position.clone();
      for (const chunk of result.chunks) {
        if (drop.alpha) stampAlphaCells(drop.alpha, chunk.cellIndices);
        spawnChunk(worldPos, { ...data, weightKg: drop.baseWeightKg }, chunk.fraction);
      }
      drop.data.weightKg = Math.max(0.1, Math.round(drop.baseWeightKg * result.mainFraction * 10) / 10);
      if (result.consumed) {
        // 남은 조각은 바닥에 떨어진 작은 고철로 남는다 (주머니 없음)
        toast(`${data.name} 거의 다 갈아냈다 — 남은 ${formatKg(drop.data.weightKg)} 조각이 남았다`, 2600);
        drop.cutState = createCutState({ partId: data.partId, requiredPower: data.requiredPower ?? 1 });
        drop.cutState.free = true;
        drop.baseWeightKg = drop.data.weightKg;
      }
    }
    refreshHud();
  }

  function cutStroke(hand, dx, dy) {
    const target = hand.target;
    if (!target) return;
    const hit = raycastAim(hand.offset.x, hand.offset.y);
    const sameTarget = hit && (
      (target.type === 'part' && hit.type === 'part' && hit.carId === target.carId && hit.data.partId === target.data.partId)
      || (target.type === 'drop' && hit.type === 'drop' && hit.drop === target.drop)
    );
    if (!sameTarget || !hit.uv) {
      hand.lastUv = null;
      return;
    }
    const uv = { x: hit.uv.x, y: hit.uv.y };
    if (!hand.lastUv) {
      hand.lastUv = uv;
      return;
    }
    const strokePx = Math.hypot(dx, dy);
    if (strokePx < 1) return;
    const power = engine.stats().power;
    const radius = cutRadiusCells(power);
    const alpha = target.type === 'part'
      ? target.vis.alpha.get(target.data.partId)
      : target.drop.alpha;
    const depthRatio = Math.min(1, cutAmountForStroke(strokePx, power, target.data.requiredPower ?? 1) * 2.2);
    if (alpha) stampGrind(alpha, hand.lastUv, uv, radius, depthRatio);
    const state = target.type === 'part'
      ? target.vis.cutStates.get(target.data.partId)
      : target.drop.cutState;
    // 궤적을 따라 셀 단위로 깎는다 (간 부분만)
    const uvDist = Math.hypot(uv.x - hand.lastUv.x, uv.y - hand.lastUv.y);
    const steps = Math.max(1, Math.min(24, Math.ceil(uvDist * CUT_GRID * 2)));
    const amountPerStep = cutAmountForStroke(strokePx, power, target.data.requiredPower ?? 1) / steps;
    let result = null;
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      result = applyCut(
        state,
        hand.lastUv.x + (uv.x - hand.lastUv.x) * t,
        hand.lastUv.y + (uv.y - hand.lastUv.y) * t,
        radius,
        amountPerStep,
      );
      if (result.shouldFall || result.consumed) break;
    }
    hand.lastUv = uv;
    particles.burst(hit.point, scratchStyle(depthRatio).sparkCount, 1.1, true);
    contactMarker.visible = true;
    contactMarker.position.copy(hit.point);
    contactMarker.lookAt(camera.position);
    grindShake = Math.min(1, grindShake + 0.35);
    audio.sandScrub(Math.min(1.4, strokePx / 16));
    if (engine.state.toolId === 'grinder') {
      const dir = new THREE.Vector3().copy(hit.point).sub(camera.position).normalize().negate();
      if (Math.random() < 0.6) { fx.cutSparks(hit.point, dir, { amount: 1 }); audio.sparkFizz(); }
    } else if (Math.random() < 0.3) {
      fx.dust(hit.point, { count: 1, size: 0.075, life: 0.45, color: '#a07348' });
    }
    if (result) handleCutResult(target, result);
  }

  /* ---------- 손 동작 ---------- */
  function bagMouthWorld() {
    return bagMesh.group.localToWorld(bagMesh.mouthLocal.clone());
  }

  function startHandAction(hand) {
    if (menuOpen || hand.mode !== 'idle' || !aimed) return;
    const other = hand.name === 'left' ? hands.right : hands.left;
    // E 모드로 완전 분리: 갈기 모드=절단만, 잡기 모드=잡기/들기만
    const action = resolveHandAction(mode, aimed.type);
    if (!action) {
      if (mode === 'grind') toast('갈기 모드다 — 잡으려면 E로 잡기 모드 전환', 1600);
      return;
    }

    if (action === 'npc') {
      const msg = engine.npc();
      toast(`👴 ${msg.speaker}: ${msg.text}`, 5200);
      return;
    }

    if (action === 'cut') {
      // 차 부품 / 바닥 부품 / 손에 든 부품 전부 다시 갈 수 있다
      if (aimed.type === 'drop' && aimed.drop.heldBy.has(hand.name)) return;
      hand.mode = 'cut';
      hand.target = aimed;
      hand.offset = { x: 0, y: 0 };
      hand.lastUv = aimed.uv ? { x: aimed.uv.x, y: aimed.uv.y } : null;
      updateLookFreeze();
      refreshHud();
      return;
    }

    if (action === 'bag') {
      const weight = bagWeight(bag);
      if (other.mode === 'grip-bag') {
        other.mode = 'bag';
        hand.mode = 'bag';
        bagState = 'held';
        bagMesh.group.visible = true;
        toast(`🎒 양손으로 가방을 들었다 (${formatKg(weight)})`, 2000);
      } else if (weight <= 30) {
        hand.mode = 'bag';
        bagState = 'held';
        toast(`🎒 가방을 들었다 (${formatKg(weight)}) — F로 메기, 놓으면 내려놓기`, 2400);
      } else {
        hand.mode = 'grip-bag';
        toast(`가방이 무겁다 (${formatKg(weight)}) — 다른 손도 잡아라`, 2400);
      }
      refreshHud();
      return;
    }

    if (action === 'grip-part') {
      const state = aimed.vis.cutStates.get(aimed.data.partId);
      hand.target = aimed;
      hand.offset = { x: 0, y: 0 };
      hand.lastUv = aimed.uv ? { x: aimed.uv.x, y: aimed.uv.y } : null;
      hand.mode = 'grip';
      maybeStartRip();
      if (!rip) {
        toast(state.loose
          ? `${aimed.data.name} 느슨하다 — 다른 손도 잡고 아래로 당겨 뜯어라`
          : `${aimed.data.name} 잡았다 — 갈려면 E 갈기 모드, 뜯으려면 양손으로 당겨봐라`, 2400);
      }
      updateLookFreeze();
      refreshHud();
      return;
    }

    if (action === 'hold-drop') {
      const drop = aimed.drop;
      const need = handsNeeded(drop.data.weightKg);
      if (need === 'too-heavy') {
        toast(`${drop.data.name} ${formatKg(drop.data.weightKg)} — 너무 무겁다. E 갈기 모드로 잘라 나눠 담아라`, 3000);
        refreshHud();
        return;
      }
      if (need === 'two' && other.mode !== 'grip-drop') {
        hand.mode = 'grip-drop';
        hand.target = drop;
        toast(`${drop.data.name} ${formatKg(drop.data.weightKg)} — 한 손으론 안 된다. 다른 손도 잡아라`, 2600);
        refreshHud();
        return;
      }
      // 이미 분리된 부품은 뜯기 동작 없이 바로 들린다
      hand.mode = 'hold';
      hand.target = drop;
      drop.heldBy.add(hand.name);
      if (other.mode === 'grip-drop' && other.target === drop) {
        other.mode = 'hold';
        drop.heldBy.add(other.name);
      }
      drop.body.resting = true;
      toast(`🤲 ${drop.data.name} 들었다 (${formatKg(drop.data.weightKg)}) — 가방 입구에 넣어라`, 2200);
      refreshHud();
    }
  }

  function maybeStartRip() {
    const gripping = Object.values(hands).filter((h) => h.mode === 'grip');
    if (gripping.length < 2) return;
    const [a, b] = gripping;
    if (a.target.carId !== b.target.carId || a.target.data.partId !== b.target.data.partId) return;
    const state = a.target.vis.cutStates.get(a.target.data.partId);
    rip = {
      carId: a.target.carId,
      partId: a.target.data.partId,
      state: createRipState(state.supportRatio, a.target.data.weightKg),
    };
    toast(state.loose
      ? '양손으로 잡았다! 마우스를 아래로 당겨 뜯어라 💪'
      : '아직 단단하다… 그래도 양손으로 당겨는 봐라 (먼저 갈면 쉬워진다)', 2600);
  }

  function releaseHand(hand) {
    const other = hand.name === 'left' ? hands.right : hands.left;
    if (hand.mode === 'hold') {
      const drop = hand.target;
      drop.heldBy.delete(hand.name);
      hand.mode = 'idle';
      hand.target = null;
      if (drop.heldBy.size > 0) {
        // 양손으로 들던 것을 한 손 놓음: 한 손으로 버틸 수 없으면 떨어진다
        if (drop.data.weightKg > 14) {
          for (const name of [...drop.heldBy]) {
            hands[name].mode = 'idle';
            hands[name].target = null;
          }
          drop.heldBy.clear();
          dropToGround(drop);
          toast('한 손으론 못 버텨서 떨어뜨렸다', 2000);
        }
        refreshHud();
        return;
      }
      // 가방 입구에 실제로 넣었는가?
      const partPos = drop.group.position;
      if (bagState !== 'worn' && isOverBagMouth(partPos, bagMouthWorld())) {
        const verdict = canInsert(bag, drop.data);
        if (verdict.ok) {
          bagInsert(bag, { ...drop.data });
          removeDrop(drop);
          bagMesh.refreshContents(bag);
          audio.cartLoad();
          toast(`🎒 ${drop.data.name} 가방에 넣었다 (총 ${formatKg(bagWeight(bag))})`, 2400);
          refreshHud();
          return;
        }
        toast(verdict.reason === 'too-heavy' ? '가방이 무게 한계다 — 안 들어간다' : '가방에 부피가 안 맞는다 — 잘라서 넣어라', 2600);
        dropToGround(drop);
        refreshHud();
        return;
      }
      // 저울 위에 놓으면 바로 계량·판매
      if (isOverScale(partPos, yard.stations.sell.pos)) {
        const { earned } = engine.sellPart(drop.data);
        audio.scaleDing();
        yard.setScaleText(`${drop.data.weightKg.toFixed(1)} kg`, '판매 완료');
        toast(`⚖️ ${drop.data.name} ${formatKg(drop.data.weightKg)} 판매: +${formatWon(earned)}`, 3200);
        removeDrop(drop);
        ui.render();
        refreshHud();
        return;
      }
      dropToGround(drop);
      refreshHud();
      return;
    }
    if (hand.mode === 'bag') {
      hand.mode = 'idle';
      if (other.mode === 'bag') {
        refreshHud();
        return; // 다른 손이 아직 들고 있다
      }
      placeBagOnGround();
      refreshHud();
      return;
    }
    if (hand.mode === 'grip' || hand.mode === 'cut' || hand.mode === 'grip-drop' || hand.mode === 'grip-bag') {
      hand.mode = 'idle';
      hand.target = null;
      hand.lastUv = null;
      if (rip && Object.values(hands).filter((h) => h.mode === 'grip').length < 2) rip = null;
      updateLookFreeze();
      refreshHud();
    }
  }

  function dropToGround(drop, throwVelocity = null) {
    const pos = drop.group.position;
    drop.body.pos = { x: pos.x, y: Math.max(pos.y, 0.4), z: pos.z };
    const front = new THREE.Vector3();
    camera.getWorldDirection(front);
    drop.body.vel = throwVelocity ?? { x: front.x * 0.5, y: 0.2, z: front.z * 0.5 };
    drop.body.resting = false;
    drop.body.bounces = 0;
  }

  function placeBagOnGround() {
    bagState = 'ground';
    bagMesh.group.visible = true;
    // 저울 근처면 플랫폼 위에, 아니면 눈앞 바닥에
    const front = new THREE.Vector3();
    camera.getWorldDirection(front);
    const pos = player.position3.add(front.multiplyScalar(0.95));
    const scalePos = yard.stations.sell.pos;
    if (Math.hypot(pos.x - scalePos.x, pos.z - scalePos.z) < 1.7) {
      bagMesh.group.position.set(scalePos.x, 0.24, scalePos.z);
      toast('🎒 가방을 저울에 올렸다 — G로 내용물 판매', 2600);
    } else {
      bagMesh.group.position.set(pos.x, 0, pos.z);
      bagMesh.group.rotation.y = player.yaw + Math.PI;
      toast('🎒 가방을 내려놨다 — 부품을 입구에 넣어라', 2200);
    }
  }

  function toggleWearBag() {
    if (bagState === 'held') {
      for (const hand of Object.values(hands)) {
        if (hand.mode === 'bag' || hand.mode === 'grip-bag') hand.mode = 'idle';
      }
      bagState = 'worn';
      bagMesh.group.visible = false;
      toast(`🎒 가방을 메었다 (${formatKg(bagWeight(bag))}) — 넣으려면 F로 내려놔라`, 2600);
    } else if (bagState === 'worn') {
      placeBagOnGround();
    } else {
      toast('가방을 먼저 손으로 잡아라 (조준 + 클릭)', 2200);
      return;
    }
    refreshHud();
  }

  function confirmSellOrStore() {
    const nearSell = stationDistance('sell') < 4.2;
    const nearWarehouse = stationDistance('warehouse') < 4.2;
    const bagOnScale = bagState === 'ground'
      && Math.hypot(bagMesh.group.position.x - yard.stations.sell.pos.x, bagMesh.group.position.z - yard.stations.sell.pos.z) < 1.7;
    if (bagOnScale && bag.items.length) {
      const items = bagEmpty(bag);
      let earned = 0;
      let kg = 0;
      for (const item of items) {
        earned += engine.sellPart(item).earned;
        kg += item.weightKg;
      }
      bagMesh.refreshContents(bag);
      audio.scaleDing();
      yard.setScaleText(`${kg.toFixed(1)} kg`, '판매 완료');
      toast(`⚖️ 가방 내용물 ${formatKg(kg)} 판매 완료: +${formatWon(earned)}`, 3800);
      ui.render();
      refreshHud();
      return;
    }
    if (nearWarehouse && bagState === 'ground' && bag.items.length) {
      const items = bagEmpty(bag);
      let stored = 0;
      const remain = [];
      for (const item of items) {
        const { storedKg, overflowKg } = engine.storePart(item);
        stored += storedKg;
        if (overflowKg > 0.001) remain.push({ ...item, weightKg: Math.round(overflowKg * 10) / 10 });
      }
      bag.items = remain;
      bagMesh.refreshContents(bag);
      audio.cartLoad();
      toast(remain.length ? `창고에 ${formatKg(stored)} 보관 — 나머지는 가방에 남았다` : `창고에 ${formatKg(stored)} 보관 완료`, 3400);
      ui.render();
      refreshHud();
      return;
    }
    toast('저울에 가방을 올리고 G, 또는 창고 앞에서 가방 내려놓고 G', 2600);
  }

  /* ---------- 입력 ---------- */
  player.onMouseDown = (button) => {
    const hand = button === 0 ? hands.left : hands.right;
    startHandAction(hand);
  };
  player.onMouseUp = (button) => {
    releaseHand(button === 0 ? hands.left : hands.right);
  };
  player.onMouseMove = (dx, dy) => {
    for (const hand of Object.values(hands)) {
      if (hand.mode === 'cut' || hand.mode === 'grip') {
        hand.offset.x += dx;
        hand.offset.y += dy;
        const len = Math.hypot(hand.offset.x, hand.offset.y);
        if (len > 320) {
          hand.offset.x *= 320 / len;
          hand.offset.y *= 320 / len;
        }
      }
      if (hand.mode === 'cut') cutStroke(hand, dx, dy);
    }
    if (rip && dy > 0) {
      const { done } = applyRip(rip.state, dy, 0);
      if (done) finishRip();
    }
  };

  function finishRip() {
    const gripping = Object.values(hands).filter((h) => h.mode === 'grip');
    if (gripping.length < 2 || !rip) return;
    const target = gripping[0].target;
    const state = target.vis.cutStates.get(target.data.partId);
    const analysis = analyzeSupport(state);
    rip = null;
    fx.shakeCamera(0.13, 0.32);
    detachPart(target.vis, target.instance, target.data, Math.max(0.08, analysis.mainCells / (CUT_GRID * CUT_GRID)), { intoHands: true });
  }

  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyM') {
      e.preventDefault();
      ensureAudio();
      audio.toggleMuted();
      refreshSoundButton();
      toast(audio.muted ? '🔇 소리 꺼짐' : '🔊 소리 켜짐', 1200);
      return;
    }
    if (e.code === 'Tab') {
      e.preventDefault();
      if (started) setMenu(!menuOpen);
      return;
    }
    if (!player.locked || menuOpen) return;
    if (e.code === 'KeyE') {
      mode = toggleMode(mode);
      cancelHandActions(); // 모드 전환 시 진행 중 갈기/잡기는 끊는다 (들고 있는 건 유지)
      toast(mode === 'grind'
        ? '✂️ 갈기 모드 — 클릭 홀드+이동으로 간 부분만 갈린다'
        : '✊ 잡기 모드 — 클릭으로 잡기/들기/뜯기', 2000);
      refreshHud();
    } else if (e.code === 'KeyF') {
      toggleWearBag();
    } else if (e.code === 'KeyG') {
      confirmSellOrStore();
    } else if (e.code === 'KeyQ') {
      // 들고 있는 부품 던지기
      for (const hand of Object.values(hands)) {
        if (hand.mode === 'hold') {
          const drop = hand.target;
          const front = new THREE.Vector3();
          camera.getWorldDirection(front);
          for (const name of [...drop.heldBy]) {
            hands[name].mode = 'idle';
            hands[name].target = null;
          }
          drop.heldBy.clear();
          dropToGround(drop, { x: front.x * 4.2, y: 2.4, z: front.z * 4.2 });
          toast(`${drop.data.name} 던졌다`, 1400);
          break;
        }
      }
      refreshHud();
    }
  });

  /* ---------- 시작/포인터락 ---------- */
  el.start.addEventListener('click', () => {
    started = true;
    el.start.classList.add('hidden');
    ensureAudio();
    player.lock();
  });
  player.onLockChange = (locked) => {
    el.crosshair.style.opacity = locked ? '1' : '0';
    if (!locked) { cancelHandActions(); audio.grinderStop(); }
    if (!locked && started && !menuOpen) {
      el.start.classList.remove('hidden');
      el.start.querySelector('.start-title').textContent = '일시정지 — 클릭해서 계속';
    } else if (locked) {
      el.start.classList.add('hidden');
    }
  };
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
  window.addEventListener('beforeunload', () => { audio.dispose(); engine.save(); });

  /* ---------- 프롬프트/게이지 ---------- */
  function refreshPrompt() {
    let prompt = '';
    let gaugeShow = false;
    if (rip) {
      const progress = Math.min(1, rip.state.force / rip.state.needed);
      gaugeShow = true;
      el.gaugeFill.style.width = `${progress * 100}%`;
      el.gaugeLabel.textContent = `💪 양손 뜯기 ${Math.floor(progress * 100)}% — 아래로 당겨라!`;
      prompt = '마우스 아래로 당기기 (양손 홀드 유지)';
    } else if (aimed?.type === 'part') {
      const state = aimed.vis.cutStates.get(aimed.data.partId);
      gaugeShow = true;
      el.gaugeFill.style.width = `${state.supportRatio * 100}%`;
      el.gaugeLabel.textContent = `${aimed.data.name} · ${MATERIALS[aimed.data.material].name} ${formatKg(aimed.data.weightKg)}`
        + ` · 지지 잔여 ${Math.round(state.supportRatio * 100)}%`
        + (state.loose ? ' · 느슨해졌다! 양손으로 뜯어라' : '');
      prompt = mode === 'grind'
        ? `✂️ 클릭 홀드+마우스 이동 = ${engine.tool.name}로 갈기 (간 궤적만 갈림) · E 잡기 모드`
        : state.loose
          ? '✊ 양손 클릭으로 잡고 아래로 당겨 뜯기 · E 갈기 모드'
          : '✊ 클릭 잡기 (양손이면 뜯기 시도) · 갈려면 E 갈기 모드';
    } else if (aimed?.type === 'drop') {
      const { data } = aimed;
      const need = handsNeeded(data.weightKg);
      prompt = mode === 'grind'
        ? `✂️ ${data.name} 다시 갈기 — 클릭 홀드+이동으로 더 작게 나눠라 (${formatKg(data.weightKg)})`
        : need === 'one'
          ? `✊ 클릭 홀드 ${data.name} 들기 (${formatKg(data.weightKg)} · 예상 ${formatWon(engine.partValue(data))})`
          : need === 'two'
            ? `✊ ${data.name} ${formatKg(data.weightKg)} — 양손으로 잡아 들어라 (좌+우 클릭)`
            : `${data.name} ${formatKg(data.weightKg)} — 너무 무겁다. E 갈기 모드로 잘라 나눠라`;
    } else if (aimed?.type === 'bag') {
      prompt = mode === 'grind'
        ? '🎒 가방은 갈 수 없다 — E 잡기 모드로 들어라'
        : `✊ 클릭 가방 들기 (${formatKg(bagWeight(bag))}) · 부품은 입구에 실제로 넣어야 수납됨`;
    } else if (aimed?.type === 'npc') {
      prompt = mode === 'grind' ? '👴 영감님은 갈 수 없다' : '✊ 클릭 왕고철 영감님과 얘기';
    } else if (stationDistance('sell') < 4.2) {
      prompt = '저울 · 가방을 올려놓고 G 판매 / 부품은 저울 위에 놓으면 바로 판매';
    } else if (stationDistance('warehouse') < 4.2) {
      prompt = '창고 · 가방 내려놓고 G 보관';
    }
    el.gauge.classList.toggle('show', gaugeShow);
    el.prompt.textContent = prompt;
    el.prompt.style.opacity = prompt ? '1' : '0';
    // 가상 손 커서 (절단/잡기 중 마우스 오프셋 표시)
    for (const hand of Object.values(hands)) {
      const cursor = hand.name === 'left' ? el.cursorLeft : el.cursorRight;
      const active = hand.mode === 'cut' || hand.mode === 'grip';
      cursor.style.opacity = active ? '1' : '0';
      if (active) {
        cursor.style.transform = `translate(calc(-50% + ${hand.offset.x}px), calc(-50% + ${hand.offset.y}px))`;
      }
    }
  }

  /* ---------- 든 물건/가방 변환 ---------- */
  const tmpV = new THREE.Vector3();
  function handAnchorWorld(side, out) {
    out.set(side * 0.34, -0.34, -0.85);
    return camera.localToWorld(out);
  }

  function updateHeld(dt) {
    for (const drop of drops) {
      if (drop.heldBy.size === 0) continue;
      if (drop.heldBy.size === 2) {
        handAnchorWorld(0, tmpV);
        tmpV.y -= 0.12;
      } else {
        handAnchorWorld(drop.heldBy.has('left') ? -1 : 1, tmpV);
      }
      drop.group.position.lerp(tmpV, Math.min(1, dt * 14));
      drop.group.rotation.x += (0.15 - drop.group.rotation.x) * Math.min(1, dt * 6);
      drop.group.rotation.z += (0 - drop.group.rotation.z) * Math.min(1, dt * 6);
      drop.body.pos = { x: drop.group.position.x, y: drop.group.position.y, z: drop.group.position.z };
    }
    if (bagState === 'held') {
      const holders = Object.values(hands).filter((h) => h.mode === 'bag');
      const side = holders.length === 2 ? 0 : holders[0]?.name === 'left' ? -1 : 1;
      handAnchorWorld(side, tmpV);
      tmpV.y -= BAG_MOUTH_HEIGHT + 0.05;
      bagMesh.group.position.lerp(tmpV, Math.min(1, dt * 12));
      bagMesh.group.rotation.y += (player.yaw + Math.PI - bagMesh.group.rotation.y) * Math.min(1, dt * 8);
    }
  }

  /* ---------- 메인 루프 ---------- */
  const clock = new THREE.Clock();
  let elapsed = 0;
  function frame() {
    requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 0.05);
    elapsed += dt;

    player.update(dt);
    fx.applyShake(camera, dt);
    aimed = player.locked && !menuOpen ? raycastAim() : null;

    // 지지 약화 → 약해진 쪽으로 점진적으로 휘는 자세 (파란 하이라이트 없음)
    for (const vis of carVisuals.values()) {
      vis.model.update(dt, elapsed);
      for (const instance of vis.model.getParts()) {
        if (instance.detached) continue;
        const state = vis.cutStates.get(instance.id);
        const bend = state.bend ?? { angleRad: 0, direction: { x: 0, y: 1 }, sag: 0, wobbleAmp: 0 };
        const wobble = bend.wobbleAmp > 0
          ? Math.sin(elapsed * 6.5 + instance.basePosition.x * 3) * bend.wobbleAmp
          : 0;
        instance.group.position.copy(instance.basePosition);
        instance.group.position.y -= bend.sag + Math.abs(wobble) * 0.4;
        instance.group.rotation.copy(instance.baseRotation);
        // 처지는 방향(UV)으로 기울인다: x방향 처짐→z축 회전, y방향 처짐→x축 회전
        instance.group.rotation.z += -bend.direction.x * bend.angleRad + wobble;
        instance.group.rotation.x += bend.direction.y * bend.angleRad * 0.7 + wobble * 0.6;
      }
    }

    // 갈기 진동 + 접촉점 마커 소멸
    if (grindShake > 0) {
      grindShake = Math.max(0, grindShake - dt * 3.2);
      camera.position.x += (Math.random() - 0.5) * 0.012 * grindShake;
      camera.position.y += (Math.random() - 0.5) * 0.012 * grindShake;
    }
    if (!Object.values(hands).some((h) => h.mode === 'cut')) contactMarker.visible = false;

    // 양손 뜯기 홀드 시간 힘
    if (rip) {
      const { done } = applyRip(rip.state, 0, dt);
      const gripping = Object.values(hands).filter((h) => h.mode === 'grip');
      if (gripping.length === 2) {
        const target = gripping[0].target;
        target.instance.group.position.x += (Math.random() - 0.5) * 0.02;
        target.instance.group.position.y += (Math.random() - 0.5) * 0.015;
      }
      if (done) finishRip();
    }

    // 떨어진 부품 물리
    for (const drop of drops) {
      if (drop.heldBy.size > 0) continue;
      stepDrop(drop.body, dt);
      drop.group.position.set(drop.body.pos.x, drop.body.pos.y, drop.body.pos.z);
      drop.group.rotation.x = drop.body.rot.x;
      drop.group.rotation.y = drop.body.rot.y;
      drop.group.rotation.z = drop.body.rot.z;
    }
    updateHeld(dt);

    // 1인칭 손/도구 뷰모델 — 손마다 도구·자세 (갈기는 손=문지르기, 잡는 손=당기기)
    const handKind = { cut: 'sand', grip: 'pull' };
    for (const hand of Object.values(hands)) {
      const holding = hand.mode === 'hold' || hand.mode === 'bag'
        || hand.mode === 'grip-bag' || hand.mode === 'grip-drop';
      viewmodel.setTool(holding ? null : engine.state.toolId, hand.name);
      const partState = hand.target?.type === 'part' && hand.target.vis
        ? hand.target.vis.cutStates.get(hand.target.data.partId)
        : null;
      viewmodel.setStance({
        moving: player.moving,
        running: player.running,
        working: hand.mode === 'cut' || hand.mode === 'grip',
        kind: handKind[hand.mode] ?? null,
        progress: partState ? 1 - partState.supportRatio : (hand.mode === 'grip' ? 0.7 : 0),
      }, hand.name);
    }
    viewmodel.update(dt, elapsed);

    // 그라인더 회전음 (갈고 있는 손이 있을 때만)
    const grinding = engine.state.toolId === 'grinder'
      && Object.values(hands).some((h) => h.mode === 'cut');
    if (grinding) {
      audio.grinderStart();
      audio.grinderLevel(0.9);
    } else {
      audio.grinderStop();
    }

    // 발걸음 (이동 거리 기준, 콘크리트/흙 구분)
    const walked = player.walkedMeters - lastWalked;
    lastWalked = player.walkedMeters;
    stepAccum += walked;
    if (player.moving && stepAccum >= (player.running ? 1.65 : 1.4)) {
      stepAccum = 0;
      const onPad = Math.abs(player.pos.x) < 12 && Math.abs(player.pos.z) < 8;
      audio.footstep(onPad ? 'concrete' : 'dirt', player.running ? 1 : 0.8);
    }

    // 달리면 시야가 살짝 넓어진다
    const targetFov = player.running ? 77 : 72;
    if (Math.abs(camera.fov - targetFov) > 0.03) {
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
      camera.updateProjectionMatrix();
    }

    yard.npcGroup.rotation.y = -Math.PI / 2.4 + Math.sin(elapsed * 0.7) * 0.08;
    yard.update(dt, elapsed);
    particles.update(dt);
    fx.update(dt);
    refreshPrompt();
    renderer.render(scene, camera);
  }
  refreshHud();
  frame();

  return { engine, player, scene, camera, renderer, hands, bag, drops, carVisuals, audio, viewmodel, fx, yard, get mode() { return mode; } };
}
