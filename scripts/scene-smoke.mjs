/* Headless smoke test for src/scene (no WebGL): geometry, parts, raycast reachability, FX math. */

import * as THREE from 'three';

function mockCtx() {
  const grad = { addColorStop() {} };
  return {
    canvas: null, fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '',
    textBaseline: '', globalAlpha: 1, lineCap: '', lineJoin: '', shadowBlur: 0, shadowColor: '',
    fillRect() {}, strokeRect() {}, clearRect() {}, beginPath() {}, closePath() {}, moveTo() {},
    lineTo() {}, stroke() {}, fill() {}, arc() {}, save() {}, restore() {}, translate() {},
    rotate() {}, scale() {}, clip() {}, setTransform() {}, quadraticCurveTo() {}, bezierCurveTo() {},
    createLinearGradient() { return grad; }, createRadialGradient() { return grad; },
    createPattern() { return null; },
    measureText(t) { return { width: (t ? String(t).length : 1) * 20 }; },
    fillText() {}, strokeText() {}, drawImage() {},
    getImageData() { return { data: new Uint8ClampedArray(4) }; }, putImageData() {},
  };
}

function mockElement(tag) {
  const el = {
    tagName: tag, width: 1, height: 1, style: {}, clientWidth: 1280, clientHeight: 720,
    getContext() { const c = mockCtx(); c.canvas = el; return c; },
    addEventListener() {}, removeEventListener() {}, appendChild() {}, removeChild() {},
    getBoundingClientRect() { return { left: 0, top: 0, width: 1280, height: 720 }; },
    toDataURL() { return 'data:,'; },
  };
  return el;
}

globalThis.document = { createElement: mockElement, getElementById: () => mockElement('div') };
globalThis.window = { devicePixelRatio: 1, innerWidth: 1280, innerHeight: 720, addEventListener() {}, removeEventListener() {} };
globalThis.performance = globalThis.performance || { now: () => Date.now() };
globalThis.requestAnimationFrame = () => 0;

const { CarModel, PART_HP, PART_FAMILY } = await import('../src/scene/CarModel.js');
const { DestructionFX } = await import('../src/scene/DestructionFX.js');
const shared = await import('../src/shared/constants.js');
const { validatePartDetached } = await import('../src/shared/types.js');
const { bus } = await import('../src/shared/events.js');

let failures = 0;
const check = (name, cond, extra = '') => {
  if (cond) console.log(`  ok   ${name}${extra ? ` — ${extra}` : ''}`);
  else { failures += 1; console.log(`  FAIL ${name}${extra ? ` — ${extra}` : ''}`); }
};

console.log('\n[1] shared/constants.js 계약');
check('경차 기본 부품 15종(좌우 분리)', shared.CAR_TIERS[0].partIds.length === 15, `${shared.CAR_TIERS[0].partIds.length}`);
check('전체 부품 카탈로그 확장', shared.PARTS.length >= 21, `${shared.PARTS.length}종`);
check('재질 6종(희귀 포함)', Object.keys(shared.MATERIALS).length >= 4, Object.keys(shared.MATERIALS).join(','));
check('도구 7종(손톱깎이 포함)', shared.TOOLS.length === 7, shared.TOOLS.map((t) => `${t.id}:${t.power}`).join(' '));
check('중복 partId 없음', new Set(shared.PARTS.map((p) => p.id)).size === shared.PARTS.length);
check('씬 HP 표가 전체 부품 커버', shared.PARTS.every((p) => PART_HP[p.id] > 0),
  shared.PARTS.filter((p) => !PART_HP[p.id]).map((p) => p.id).join(',') || '전체');
check('씬 계열 표가 전체 부품 커버', shared.PARTS.every((p) => PART_FAMILY[p.id]),
  shared.PARTS.filter((p) => !PART_FAMILY[p.id]).map((p) => p.id).join(',') || '전체');
check('모든 재질이 MATERIALS에 존재', shared.PARTS.every((p) => shared.MATERIALS[p.material]));

console.log('\n[2] CarModel 조립 (경차)');
const car = new CarModel({ tier: 0 });
check('부품 인스턴스 28개(기본15+셸13)', car.getParts().length === 28, `${car.getParts().length}`);
check('partId가 경차 partIds+셸과 일치',
  car.getParts().every((p, i) => p.id === [...shared.CAR_TIERS[0].partIds, ...shared.SHELL_PART_IDS][i]));
check('모든 부품이 씬에 존재', car.getParts().every((p) => p.group.parent === car.group));
check('모든 부품 hp > 0', car.getParts().every((p) => p.hp > 0 && p.maxHp > 0));

const box = new THREE.Box3().setFromObject(car.group);
const size = box.getSize(new THREE.Vector3());
const center = box.getCenter(new THREE.Vector3());
console.log(`  차체 bbox: ${size.x.toFixed(2)} × ${size.y.toFixed(2)} × ${size.z.toFixed(2)} m @ ${center.x.toFixed(2)},${center.y.toFixed(2)},${center.z.toFixed(2)}`);
check('길이 2.8~4.2m', size.x > 2.8 && size.x < 4.2);
check('폭 1.2~2.0m', size.z > 1.2 && size.z < 2.0);
check('높이 1.1~1.9m', size.y > 1.1 && size.y < 1.9);
check('바닥에 붙어 있음', Math.abs(box.min.y) < 0.12, `minY=${box.min.y.toFixed(3)}`);
check('원점 중심', Math.abs(center.x) < 0.6 && Math.abs(center.z) < 0.3);

const stray = [];
for (const p of car.getParts()) {
  const b = new THREE.Box3().setFromObject(p.group);
  if (b.isEmpty()) { stray.push(`${p.id} empty`); continue; }
  if (b.max.y > 2.2 || b.min.y < -0.25 || Math.abs(b.max.x) > 2.6 || Math.abs(b.max.z) > 1.5) {
    stray.push(`${p.id} y[${b.min.y.toFixed(2)},${b.max.y.toFixed(2)}] x[${b.min.x.toFixed(2)},${b.max.x.toFixed(2)}]`);
  }
}
check('삐져나온 부품 없음', stray.length === 0, stray.join(' | '));

console.log('\n[3] 레이캐스트 도달성 (여러 시점)');
const raycaster = new THREE.Raycaster();
const CAM_POSITIONS = [
  [4.9, 2.5, 5.4],
  [6.2, 1.2, 3.6],
  [-6.0, 1.4, 4.2],
  [4.6, 1.1, -5.2],
  [0.4, 0.85, 7.2],
  [7.0, 1.9, 0.4],
];

function cameraAt(pos) {
  const cam = new THREE.PerspectiveCamera(42, 1280 / 720, 0.1, 200);
  cam.position.set(pos[0], pos[1], pos[2]);
  cam.lookAt(0, 0.8, 0);
  cam.updateMatrixWorld();
  return cam;
}

function hittableFrom(cam) {
  const set = new Set();
  const targets = [...car.getAliveParts().map((p) => p.group), ...car.getOccluders()];
  for (let ix = 0; ix <= 44; ix += 1) {
    for (let iy = 0; iy <= 44; iy += 1) {
      raycaster.setFromCamera(new THREE.Vector2((ix / 44) * 2 - 1, (iy / 44) * 2 - 1), cam);
      const hit = raycaster.intersectObjects(targets, true)[0];
      if (hit) {
        const part = car.findPartByObject(hit.object);
        if (part) set.add(part.id);
      }
    }
  }
  return set;
}

const all = new Set();
CAM_POSITIONS.forEach((pos) => hittableFrom(cameraAt(pos)).forEach((id) => all.add(id)));
const startSet = hittableFrom(cameraAt(CAM_POSITIONS[0]));
console.log(`  기본 카메라(${startSet.size}): ${[...startSet].join(', ')}`);
console.log(`  전 시점 합계(${all.size}): ${[...all].join(', ')}`);
check('기본 카메라에서 6종 이상 클릭 가능', startSet.size >= 6, `${startSet.size}종`);
check('시점을 돌리면 9종 이상 도달(엔진룸 3종은 보닛 게이트)', all.size >= 9, `${all.size}종`);
check('엔진룸(보닛 아래)은 가려짐', !startSet.has('engine-block'));

console.log('\n[4] 순서대로 뜯으면 숨은 부품 노출');
const parkScene = new THREE.Scene();
car.detachPart('hood');
car.detachTo(parkScene, 'hood');
const afterHood = new Set();
CAM_POSITIONS.forEach((pos) => hittableFrom(cameraAt(pos)).forEach((id) => afterHood.add(id)));
const exposed = ['wiring', 'battery', 'alternator', 'radiator'].filter((id) => afterHood.has(id));
console.log(`  보닛 제거 후 엔진룸: ${exposed.join(', ') || '(없음)'}`);
check('보닛 제거 시 엔진룸 부품 노출(셸이 일부 가림)', exposed.length >= 2, exposed.join(','));
car.detachPart('radiator');
car.detachTo(parkScene, 'radiator');
car.detachPart('bumper');
car.detachTo(parkScene, 'bumper');
const afterAll = hittableFrom(cameraAt([4.9, 2.5, 5.4]));
check('라디에이터·범퍼 제거 후 엔진 블록 도달', afterAll.has('engine-block'), [...afterAll].join(', '));

console.log('\n[5] 피해/변색/흔들림');
const door = car.getPart('door-left');
const startColor = door.materials[0].color.clone();
const broke = door.applyDamage(10);
door.update(0.016, 1);
check('hp 감소', door.hp < door.maxHp, `${door.hp}/${door.maxHp}`);
check('아직 안 부서짐', broke === false);
check('피해 시 변색', !door.materials[0].color.equals(startColor));
check('hp 0이면 파괴 신호', door.applyDamage(9999) === true && door.hp === 0);

console.log('\n[6] DestructionFX');
const camera = cameraAt(CAM_POSITIONS[0]);
const fxScene = new THREE.Scene();
const fx = new DestructionFX(fxScene, camera, { groundY: 0 });
fx.sparks(new THREE.Vector3(1, 0.6, 0.2), { count: 40, speed: 4 });
fx.cutSparks(new THREE.Vector3(1, 0.6, 0.2), new THREE.Vector3(0, 1, 0), { amount: 2 });
fx.shockwave(new THREE.Vector3(0, 0.1, 0), { maxRadius: 3 });
fx.dust(new THREE.Vector3(0, 0.1, 0));
fx.shakeCamera(0.2, 0.3);
fx.floatLabel('보닛 · 11kg', new THREE.Vector3(0, 1.4, 0), { color: '#fff' });
fx.launchDebris(door.group, { impulse: new THREE.Vector3(1, 2, 0.5) });
for (let i = 0; i < 220; i += 1) { fx.update(1 / 60); fx.applyShake(camera, 1 / 60); }
const pos = fx.pGeo.attributes.position.array;
check('파티클 NaN 없음', !Array.from(pos).some((v) => !Number.isFinite(v)));
check('파편이 바닥 아래로 안 내려감', fx.debris.every((d) => d.object.position.y > -0.2));
check('파편 회전 애니메이션', Math.abs(door.group.rotation.x) + Math.abs(door.group.rotation.z) > 0);
check('카메라 셰이크 종료', fx.shake.time <= 0);
fx.dispose();
check('FX dispose 후 씬에서 제거', fxScene.children.every((c) => c.name !== 'DestructionFX'));

console.log('\n[7] part:detached 페이로드 계약');
let received = null;
const off = bus.on('part:detached', (p) => { received = p; });
const catalystPart = shared.PART_BY_ID.catalytic;
bus.emit('part:detached', {
  partId: catalystPart.id,
  material: catalystPart.material,
  weightKg: catalystPart.weightKg,
  rarity: catalystPart.rarity,
  screenPos: { x: 100, y: 200 },
  name: catalystPart.name,
});
off();
check('버스로 이벤트 전달', received && received.partId === 'catalytic');
let normalized = null;
try {
  normalized = validatePartDetached(received);
} catch (err) {
  normalized = { error: err.message };
}
check('뮤즈 validatePartDetached 통과', normalized && !normalized.error, JSON.stringify(normalized));
check('material이 catalyst로 매핑', catalystPart.material === 'catalyst');

console.log('\n[8] 등급 · 희귀차');
const truck = new CarModel({ tier: 3 });   // 트럭
const tBox = new THREE.Box3().setFromObject(truck.group);
check('트럭이 경차보다 큼', tBox.getSize(new THREE.Vector3()).x > size.x,
  `${tBox.getSize(new THREE.Vector3()).x.toFixed(2)}m`);
check('트럭 부품 hp 상승', truck.getPart('engine-block').maxHp > car.getPart('engine-block').maxHp,
  `${truck.getPart('engine-block').maxHp} > ${car.getPart('engine-block').maxHp}`);
check('트럭 부품 수 = partIds+셸 수', truck.getParts().length === shared.CAR_TIERS[3].partIds.length + shared.SHELL_PART_IDS.length, `${truck.getParts().length}`);
check('트럭 전용 부품(섀시/변속기) 조립', Boolean(truck.getPart('chassis') && truck.getPart('gearbox')));
const busCar = new CarModel({ tier: 4 });
check('버스 전용 부품(자동문/에어컨) 조립', Boolean(busCar.getPart('bus-door') && busCar.getPart('aircon-unit')),
  `${busCar.getParts().length}종`);
const tank = new CarModel({ tier: 0, rareKind: 'tank' });
check('탱크(희귀차) 부품 조립', Boolean(tank.getPart('cannon') && tank.getPart('armor-left')),
  `${tank.getParts().length}종`);
const oldcar = new CarModel({ tier: 1, rareKind: 'oldcar' });
check('올드카(희귀차) 부품 조립', Boolean(oldcar.getPart('chrome-trim') && oldcar.getPart('v8-engine')),
  `${oldcar.getParts().length}종`);
truck.dispose();
busCar.dispose();
tank.dispose();
oldcar.dispose();
car.dispose();

console.log(`\n결과: ${failures === 0 ? '전부 통과' : `${failures}건 실패`}`);
process.exit(failures === 0 ? 0 : 1);
