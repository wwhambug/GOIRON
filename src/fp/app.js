/**
 * 1인칭 노가다 모드 — 직접 걸어가서 사포질/볼트 풀기로 부품을 떼고,
 * 바닥에 툭 떨어진 부품을 주워 저울까지 운반해 파는 수직 슬라이스.
 *
 * 경제·스킬맵·저장은 기존 src/game 엔진 그대로 쓴다.
 *  - 부품 탈거: engine.detachPartPhysical (창고 직행이 아니라 바닥 드랍)
 *  - 저울 판매: engine.sellPart (무게 × 오늘 시세)
 *  - 창고 보관: engine.storePart
 *  - Tab 메뉴: 기존 UI 패널(시세/도구/빚/스킬맵) 재사용
 */

import * as THREE from 'three';
import { GameEngine } from '../game/engine.js';
import { bus } from '../shared/events.js';
import { MATERIALS } from '../shared/constants.js';
import { CarModel } from '../scene/CarModel.js';
import { mountUi } from '../ui/app.js';
import { formatKg, formatWon } from '../ui/viewmodel.js';
import { buildYard } from './world.js';
import { PlayerController } from './player.js';
import {
  CircularDrag,
  LOOSEN_AT,
  WORK_KIND,
  WORK_LABEL,
  applyBoltTurn,
  applyHold,
  applyPull,
  applySand,
  boltsLoosened,
  canCarry,
  carryAdd,
  carryClear,
  carrySpeedFactor,
  carryWeight,
  createCarry,
  createDropBody,
  createWorkState,
  isLoosened,
  stepDrop,
  workProgress,
} from './logic.js';

const WORK_RANGE = 3.6;
const PICKUP_RANGE = 3.4;
const RUST_COLOR = new THREE.Color(0x7a4a2c);
const MATERIAL_COLOR = {
  iron: 0x8a8f96, copper: 0xb87333, aluminum: 0xc9ced4,
  catalyst: 0xd8c26a, titanium: 0x9fb4c7, platinum: 0xe8e8f2,
};

/** 작업 먼지/불꽃 파티클 풀 */
class Particles {
  constructor(scene, count = 240) {
    this.positions = new Float32Array(count * 3).fill(-50);
    this.velocities = new Float32Array(count * 3);
    this.life = new Float32Array(count);
    this.cursor = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({
      color: 0xd8b98a, size: 0.045, transparent: true, opacity: 0.9, depthWrite: false,
    }));
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  burst(at, n = 3, spread = 0.9) {
    for (let i = 0; i < n; i += 1) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % this.life.length;
      this.positions.set([at.x, at.y, at.z], idx * 3);
      this.velocities.set([
        (Math.random() - 0.5) * spread,
        Math.random() * 0.9,
        (Math.random() - 0.5) * spread,
      ], idx * 3);
      this.life[idx] = 0.45 + Math.random() * 0.3;
    }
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
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.05, 160);
  scene.add(camera);
  const yard = buildYard(scene);
  const particles = new Particles(scene);

  /* 손에 든 도구 뷰모델 (칫솔/렌치 느낌의 단순 모델) */
  const toolView = new THREE.Group();
  const toolHandle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.016, 0.02, 0.3, 8),
    new THREE.MeshStandardMaterial({ color: 0x8a5a33, roughness: 0.8 }),
  );
  toolHandle.rotation.x = Math.PI / 2.4;
  const toolHead = new THREE.Mesh(
    new THREE.BoxGeometry(0.07, 0.05, 0.16),
    new THREE.MeshStandardMaterial({ color: 0xc9a86a, roughness: 1 }),
  );
  toolHead.position.set(0, 0.045, -0.17);
  toolView.add(toolHandle, toolHead);
  toolView.position.set(0.34, -0.32, -0.62);
  toolView.rotation.set(0.25, -0.18, 0.1);
  camera.add(toolView);

  const player = new PlayerController(camera, renderer.domElement, {
    colliders: yard.colliders,
    bounds: yard.bounds,
  });

  /* ---------- 상태 ---------- */
  const carry = createCarry();
  const drops = []; // {id, group, body, data}
  const workStates = new Map(); // partId -> work state
  let carModel = null;
  let pendingCarTimer = null;
  let aimedPart = null; // {instance, data, point, distance}
  let aimedDrop = null;
  let workingPartId = null;
  let started = false;
  let menuOpen = false;
  let dropSeq = 0;
  const circular = new CircularDrag();
  const raycaster = new THREE.Raycaster();
  raycaster.far = 8;

  /* ---------- HUD ---------- */
  const el = {
    money: $('#hud-money'), debt: $('#hud-debt'), tool: $('#hud-tool'),
    prompt: $('#prompt'), gauge: $('#gauge'), gaugeLabel: $('#gauge-label'),
    gaugeFill: $('#gauge-fill'), carry: $('#carry'), toast: $('#toast'),
    start: $('#start-overlay'), menu: $('#menu'), crosshair: $('#crosshair'),
  };
  let toastTimer = null;
  function toast(message, ms = 3400) {
    el.toast.textContent = message;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), ms);
  }

  function refreshHud() {
    const s = engine.state;
    el.money.textContent = `💰 ${formatWon(s.money)}`;
    el.debt.textContent = `빚 ${formatWon(s.debtRemaining)}`;
    el.tool.textContent = `🔧 ${engine.tool.name} (힘 ${engine.stats().power.toFixed(1)}) · 창고 ${formatKg(Object.values(s.inventory).reduce((a, b) => a + b, 0))}/${formatKg(s.warehouseCapacityKg)}`;
    const w = carryWeight(carry);
    el.carry.innerHTML = carry.items.length === 0
      ? '<span class="muted">수레 비어 있음</span>'
      : carry.items.map((i) => `<div>🧺 ${i.name} · ${formatKg(i.weightKg)}</div>`).join('')
        + `<div class="carry-total">${formatKg(w)} / ${formatKg(carry.capacityKg)}</div>`;
    player.speedFactor = carrySpeedFactor(carry);
  }

  /* ---------- 차 스폰/교체 ---------- */
  function buildCarVisual() {
    const car = engine.currentCar;
    if (!car) return;
    if (carModel) {
      scene.remove(carModel.root);
      carModel.dispose();
    }
    workStates.clear();
    aimedPart = null;
    workingPartId = null;
    player.lookFrozen = false;
    carModel = new CarModel({
      tier: car.tier ?? 0,
      rareKind: car.rareKind,
      partIds: car.parts.map((p) => p.partId),
    });
    carModel.root.position.copy(yard.carStand);
    scene.add(carModel.root);
    // 녹슨 상태로 시작: 작업 진행도에 따라 원래 색으로 돌아온다
    for (const instance of carModel.getParts()) applyRust(instance, 0);
    refreshHud();
  }

  function applyRust(instance, progress) {
    const kind = workStates.get(instance.id)?.kind ?? WORK_KIND[instance.id];
    const rustiness = kind === 'sand' ? (1 - progress) * 0.78 : (1 - progress) * 0.4;
    instance.materials.forEach((m, i) => {
      if (!m || !instance.baseColors[i] || !m.color) return;
      m.color.copy(instance.baseColors[i]).lerp(RUST_COLOR, rustiness);
    });
  }

  bus.on('car:spawned', (e) => {
    if (!carModel) {
      buildCarVisual();
      return;
    }
    // 완파 직후엔 떨어진 부품을 주울 시간을 주고 다음 차를 들인다
    clearTimeout(pendingCarTimer);
    pendingCarTimer = setTimeout(() => {
      buildCarVisual();
      toast(e.rare ? `✨ 희귀차 입고: ${e.name}!` : `🚗 다음 차 입고: ${e.name}`);
    }, 2400);
  });
  bus.on('car:destroyed', (e) => {
    toast(`🎉 ${e.name} 완파! (총 ${e.carsDestroyed}대, 스킬포인트 +${e.bonusSkillPoints}) 떨어진 부품부터 챙겨라`, 4200);
  });
  bus.on('tool:changed', refreshHud);
  bus.on('money:changed', refreshHud);
  bus.on('scrap:changed', refreshHud);

  /* ---------- Tab 메뉴 (기존 UI 패널) ---------- */
  const ui = mountUi($('#menu-ui'), engine, { onToolChanged: () => refreshHud() });
  function setMenu(open) {
    menuOpen = open;
    el.menu.classList.toggle('open', open);
    if (open) {
      ui.render();
      player.unlock();
    } else if (started) {
      player.lock();
    }
  }

  /* ---------- 오프라인/자동화 ---------- */
  const offline = engine.applyOffline();
  engine.spawnCar();
  if (offline.earned > 0 || offline.producedKg > 0) {
    toast(`🤖 자리 비운 동안 자동화 수익 +${formatWon(offline.earned)}`);
  }
  setInterval(() => {
    const result = engine.tick(1);
    if (result.producedKg > 0) refreshHud();
  }, 1000);

  /* ---------- 조준 ---------- */
  function updateAim() {
    aimedPart = null;
    aimedDrop = null;
    if (!carModel && drops.length === 0) return;
    raycaster.setFromCamera({ x: 0, y: 0 }, camera);
    const targets = [];
    if (carModel) {
      for (const instance of carModel.getAliveParts()) targets.push(instance.group);
    }
    for (const drop of drops) targets.push(drop.group);
    const hits = raycaster.intersectObjects(targets, true);
    for (const hit of hits) {
      if (hit.distance > WORK_RANGE + 1.5) break;
      const instance = carModel?.findPartByObject(hit.object);
      if (instance && !instance.detached && hit.distance <= WORK_RANGE) {
        const data = engine.currentCar?.parts.find((p) => p.partId === instance.id);
        if (data && !data.detached) {
          aimedPart = { instance, data, point: hit.point, distance: hit.distance };
          return;
        }
      }
      let node = hit.object;
      while (node && node.userData.dropId === undefined) node = node.parent;
      if (node && hit.distance <= PICKUP_RANGE) {
        aimedDrop = drops.find((d) => d.id === node.userData.dropId) ?? null;
        if (aimedDrop) return;
      }
    }
  }

  function nearestStation() {
    const p = player.position3;
    let best = null;
    for (const [id, station] of Object.entries(yard.stations)) {
      const dist = Math.hypot(p.x - station.pos.x, p.z - station.pos.z);
      if (dist <= station.radius && (!best || dist < best.dist)) best = { id, station, dist };
    }
    return best;
  }

  /* ---------- 작업 ---------- */
  function workStateFor(data) {
    let state = workStates.get(data.partId);
    if (!state) {
      state = createWorkState(data);
      workStates.set(data.partId, state);
    }
    return state;
  }

  function afterWork(instance, data, result) {
    applyRust(instance, result.progress);
    if (aimedPart?.instance === instance) particles.burst(aimedPart.point, 2);
    if (result.done) detachToGround(instance, data);
    else if (result.blocked) {
      toast(`도구가 약하다 — ${data.name}에는 힘 ${data.requiredPower} 필요 (Tab에서 도구 구매)`, 2200);
    }
  }

  function detachToGround(instance, data) {
    const detached = engine.detachPartPhysical(data.partId);
    if (!detached) return;
    carModel.detachPart(data.partId);
    carModel.detachTo(scene, data.partId);
    const group = instance.group;
    const worldPos = new THREE.Vector3();
    group.getWorldPosition(worldPos);
    const size = new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3());
    const radius = THREE.MathUtils.clamp(size.length() / 2.6, 0.16, 0.55);
    // 차 중심에서 바깥쪽으로 살짝 튀며 툭 떨어진다
    const outward = new THREE.Vector3(worldPos.x, 0, worldPos.z);
    if (outward.lengthSq() < 0.01) outward.set(0, 0, 1);
    outward.normalize();
    dropSeq += 1;
    group.userData.dropId = dropSeq;
    const body = createDropBody({
      position: { x: worldPos.x, y: worldPos.y, z: worldPos.z },
      velocity: { x: outward.x * 0.8, y: 0.4, z: outward.z * 0.8 },
      radius,
    });
    body.rot = { x: group.rotation.x, y: group.rotation.y, z: group.rotation.z };
    drops.push({
      id: dropSeq,
      group,
      body,
      data: {
        partId: detached.partId, name: detached.name, material: detached.material,
        weightKg: detached.weightKg, rarity: detached.rarity,
      },
    });
    workStates.delete(data.partId);
    workingPartId = null;
    player.lookFrozen = false;
    toast(`툭! ${detached.name} 떨어졌다 (${formatKg(detached.weightKg)}) — E로 줍기`, 2600);
    refreshHud();
  }

  player.onMouseDown = () => {
    if (!aimedPart || menuOpen) return;
    workingPartId = aimedPart.data.partId;
    player.lookFrozen = true;
    circular.reset();
  };
  player.onMouseUp = () => {
    workingPartId = null;
    player.lookFrozen = false;
  };
  player.onMouseMove = (dx, dy) => {
    if (!workingPartId || !aimedPart || aimedPart.data.partId !== workingPartId) return;
    const { instance, data } = aimedPart;
    const state = workStateFor(data);
    const power = engine.stats().power;
    let result = null;
    if (state.kind === 'sand') result = applySand(state, Math.hypot(dx, dy), power);
    else if (state.kind === 'bolt') result = applyBoltTurn(state, circular.addMovement(dx, dy), power);
    else if (state.kind === 'pull') result = applyPull(state, dy, 0, power);
    if (result) afterWork(instance, data, result);
  };

  /* ---------- 상호작용 (E / Q / Tab) ---------- */
  function pickup(drop) {
    if (!canCarry(carry, drop.data.weightKg)) {
      toast(`수레가 꽉 찼다 (${formatKg(carryWeight(carry))}/${formatKg(carry.capacityKg)}) — 저울이나 창고부터 다녀와`, 2800);
      return;
    }
    carryAdd(carry, { ...drop.data });
    scene.remove(drop.group);
    drops.splice(drops.indexOf(drop), 1);
    toast(`🧺 ${drop.data.name} 실었다 (${formatKg(carryWeight(carry))}/${formatKg(carry.capacityKg)})`, 1800);
    refreshHud();
  }

  function sellCarried() {
    if (carry.items.length === 0) {
      toast('팔 게 없다. 부품부터 뜯어 와라.', 2200);
      return;
    }
    const items = carryClear(carry);
    let earned = 0;
    let kg = 0;
    for (const item of items) {
      earned += engine.sellPart(item).earned;
      kg += item.weightKg;
    }
    toast(`⚖️ ${formatKg(kg)} 판매 완료: +${formatWon(earned)}`, 3600);
    refreshHud();
    ui.render();
  }

  function storeCarried() {
    if (carry.items.length === 0) {
      toast('보관할 게 없다.', 2000);
      return;
    }
    let stored = 0;
    const remain = [];
    for (const item of carry.items) {
      const { storedKg, overflowKg } = engine.storePart(item);
      stored += storedKg;
      if (overflowKg > 0.001) remain.push({ ...item, weightKg: Math.round(overflowKg * 10) / 10 });
    }
    carry.items = remain;
    toast(remain.length
      ? `창고에 ${formatKg(stored)} 보관 — 창고가 꽉 차서 나머지는 수레에 남았다`
      : `창고에 ${formatKg(stored)} 보관 완료`, 3200);
    refreshHud();
    ui.render();
  }

  function dropCarried() {
    const item = carry.items.pop();
    if (!item) return;
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.3, 0.42),
      new THREE.MeshStandardMaterial({
        color: MATERIAL_COLOR[item.material] ?? 0x8a8f96, roughness: 0.6, metalness: 0.5,
      }),
    );
    mesh.castShadow = true;
    const front = new THREE.Vector3();
    camera.getWorldDirection(front);
    const pos = player.position3.add(front.multiplyScalar(0.9));
    mesh.position.set(pos.x, 1.1, pos.z);
    scene.add(mesh);
    dropSeq += 1;
    mesh.userData.dropId = dropSeq;
    drops.push({
      id: dropSeq,
      group: mesh,
      body: createDropBody({
        position: { x: pos.x, y: 1.1, z: pos.z },
        velocity: { x: front.x * 1.2, y: 0.6, z: front.z * 1.2 },
        radius: 0.3,
      }),
      data: item,
    });
    toast(`${item.name} 내려놓았다`, 1500);
    refreshHud();
  }

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Tab') {
      e.preventDefault();
      if (started) setMenu(!menuOpen);
      return;
    }
    if (!player.locked || menuOpen) return;
    if (e.code === 'KeyE') {
      if (aimedDrop) pickup(aimedDrop);
      else {
        const near = nearestStation();
        if (!near) return;
        if (near.id === 'sell') sellCarried();
        else if (near.id === 'warehouse') storeCarried();
        else if (near.id === 'npc') {
          const msg = engine.npc();
          toast(`👴 ${msg.speaker}: ${msg.text}`, 5200);
        }
      }
    } else if (e.code === 'KeyQ') {
      dropCarried();
    }
  });

  /* ---------- 시작/포인터락 ---------- */
  el.start.addEventListener('click', () => {
    started = true;
    el.start.classList.add('hidden');
    player.lock();
  });
  player.onLockChange = (locked) => {
    el.crosshair.style.opacity = locked ? '1' : '0';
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
  window.addEventListener('beforeunload', () => engine.save());

  /* ---------- 프롬프트/게이지 ---------- */
  function refreshPrompt() {
    let prompt = '';
    if (aimedPart) {
      const { data } = aimedPart;
      const state = workStateFor(data);
      const progress = workProgress(state);
      const weak = engine.stats().power < data.requiredPower;
      el.gauge.classList.add('show');
      el.gaugeFill.style.width = `${progress * 100}%`;
      const boltText = state.kind === 'bolt'
        ? ` · 볼트 ${boltsLoosened(state)}/${state.boltsTotal} 풀림` : '';
      el.gaugeLabel.textContent =
        `${data.name} · ${MATERIALS[data.material].name} ${formatKg(data.weightKg)} · 작업 ${Math.floor(progress * 100)}%${boltText}`
        + (isLoosened(state) && progress < 1 ? ' · 느슨해졌다!' : '');
      prompt = weak
        ? `⚠️ 도구가 약해 오래 걸린다 (힘 ${data.requiredPower} 권장) — ${WORK_LABEL[state.kind]}`
        : WORK_LABEL[state.kind];
    } else {
      el.gauge.classList.remove('show');
      if (aimedDrop) {
        const { data } = aimedDrop;
        prompt = `[E] ${data.name} 줍기 (${formatKg(data.weightKg)} · 예상 ${formatWon(engine.partValue(data))})`;
      } else {
        const near = nearestStation();
        if (near?.id === 'sell') {
          const value = carry.items.reduce((sum, i) => sum + engine.partValue(i), 0);
          prompt = carry.items.length
            ? `[E] 저울에 올려 팔기 — ${formatKg(carryWeight(carry))} · 예상 ${formatWon(value)}`
            : '저울 · 판매 — 뜯은 부품을 수레에 실어 와라';
        } else if (near?.id === 'warehouse') {
          prompt = carry.items.length
            ? `[E] 창고에 보관 (${formatKg(carryWeight(carry))}) — 시세 오를 때 Tab에서 팔기`
            : '창고 — 보관할 부품을 실어 와라';
        } else if (near?.id === 'npc') {
          prompt = '[E] 왕고철 영감님과 얘기';
        }
      }
    }
    el.prompt.textContent = prompt;
    el.prompt.style.opacity = prompt ? '1' : '0';
  }

  /* ---------- 메인 루프 ---------- */
  const clock = new THREE.Clock();
  let elapsed = 0;
  function frame() {
    requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 0.05);
    elapsed += dt;

    player.update(dt);
    updateAim();

    // 하이라이트
    if (carModel) {
      for (const instance of carModel.getParts()) {
        instance.setHighlight(aimedPart?.instance === instance);
      }
      carModel.update(dt, elapsed);
      // 느슨해진 부품 처짐 + 작업 중 흔들림
      for (const [partId, state] of workStates) {
        const instance = carModel.getPart(partId);
        if (!instance || instance.detached) continue;
        const p = workProgress(state);
        const sag = p > LOOSEN_AT ? (p - LOOSEN_AT) / (1 - LOOSEN_AT) : 0;
        instance.group.position.copy(instance.basePosition);
        instance.group.position.y -= sag * 0.07;
        instance.group.rotation.copy(instance.baseRotation);
        instance.group.rotation.z += sag * 0.06;
        if (workingPartId === partId) {
          instance.group.position.x += (Math.random() - 0.5) * 0.012;
          instance.group.position.y += (Math.random() - 0.5) * 0.012;
        }
      }
    }

    // 홀드/당기기 시간 진행
    if (workingPartId && aimedPart?.data.partId === workingPartId) {
      const state = workStateFor(aimedPart.data);
      const power = engine.stats().power;
      if (state.kind === 'hold') afterWork(aimedPart.instance, aimedPart.data, applyHold(state, dt, power));
      else if (state.kind === 'pull') afterWork(aimedPart.instance, aimedPart.data, applyPull(state, 0, dt, power));
      if (aimedPart && aimedPart.distance > WORK_RANGE + 0.4) player.onMouseUp();
    }

    // 떨어진 부품 물리
    for (const drop of drops) {
      stepDrop(drop.body, dt);
      drop.group.position.set(drop.body.pos.x, drop.body.pos.y, drop.body.pos.z);
      drop.group.rotation.x = drop.body.rot.x;
      drop.group.rotation.y = drop.body.rot.y;
      drop.group.rotation.z = drop.body.rot.z;
    }

    // 도구 뷰모델 움직임
    const scrubbing = workingPartId !== null;
    toolView.position.x = 0.34 + (scrubbing ? Math.sin(elapsed * 26) * 0.035 : 0);
    toolView.position.y = -0.32 + (scrubbing ? Math.cos(elapsed * 26) * 0.02 : Math.sin(elapsed * 1.8) * 0.006);
    toolView.rotation.z = 0.1 + (scrubbing ? Math.sin(elapsed * 26) * 0.14 : 0);

    // 왕고철 idle 흔들림
    yard.npcGroup.rotation.y = -Math.PI / 2.4 + Math.sin(elapsed * 0.7) * 0.08;

    particles.update(dt);
    refreshPrompt();
    renderer.render(scene, camera);
  }
  refreshHud();
  frame();

  return { engine, player, scene, camera, renderer };
}
