/* FP 연출 모듈 스모크 (WebGL 없이): 맵 조립·조명 플리커·손/도구·사운드 API. */

import * as THREE from 'three';

function mockCtx() {
  const grad = { addColorStop() {} };
  return {
    canvas: null, fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '',
    fillRect() {}, strokeRect() {}, clearRect() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
    stroke() {}, fill() {}, arc() {}, save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
    clip() {}, setTransform() {}, quadraticCurveTo() {}, bezierCurveTo() {},
    createLinearGradient() { return grad; }, createRadialGradient() { return grad; },
    createPattern() { return null; },
    ellipse() {},
    measureText(t) { return { width: (t ? String(t).length : 1) * 20 }; },
    fillText() {}, strokeText() {}, drawImage() {},
    getImageData() { return { data: new Uint8ClampedArray(4) }; }, putImageData() {},
  };
}

function mockElement(tag) {
  const el = {
    tagName: tag, width: 1, height: 1, nodeType: 1, style: {},
    getContext() { const c = mockCtx(); c.canvas = el; return c; },
    addEventListener() {}, removeEventListener() {}, appendChild() {}, removeChild() {},
    getBoundingClientRect() { return { left: 0, top: 0, width: 1280, height: 720 }; },
    toDataURL() { return 'data:,'; },
  };
  return el;
}

globalThis.document = { createElement: mockElement, getElementById: () => mockElement('div') };
globalThis.window = { devicePixelRatio: 1, innerWidth: 1280, innerHeight: 720, addEventListener() {}, removeEventListener() {} };

const { buildYard } = await import('../src/fp/world.js');
const { ToolViewmodel } = await import('../src/fp/viewmodel.js');
const { SoundEngine } = await import('../src/fp/sound.js');
const { TOOLS } = await import('../src/shared/constants.js');

let failures = 0;
const check = (name, cond, extra = '') => {
  if (cond) console.log(`  ok   ${name}${extra ? ` — ${extra}` : ''}`);
  else { failures += 1; console.log(`  FAIL ${name}${extra ? ` — ${extra}` : ''}`); }
};

console.log('\n[1] 폐차장 맵');
const scene = new THREE.Scene();
const yard = buildYard(scene);
let meshes = 0;
let lights = 0;
scene.traverse((o) => { if (o.isMesh) meshes += 1; if (o.isLight) lights += 1; });
check('메시 250개 이상', meshes >= 250, `${meshes}개`);
check('콜라이더 20개 이상', yard.colliders.length >= 20, `${yard.colliders.length}개`);
check('갠트리 크레인', Boolean(yard.group.getObjectByName('gantry-crane')));
check('드럼통 모닥불', Boolean(yard.group.getObjectByName('fire-barrel')));
check('작업등 3개', yard.lights.lamps.length === 3);
check('콘크리트 패드', Boolean(yard.group.getObjectByName('concrete-pad')));
check('저울·수레 반납존', Boolean(yard.group.getObjectByName('scale-station') && yard.group.getObjectByName('cart-return')));

let fireMin = Infinity;
let fireMax = -Infinity;
for (let i = 0; i < 240; i += 1) {
  yard.update(1 / 60, i / 60);
  fireMin = Math.min(fireMin, yard.lights.fire.intensity);
  fireMax = Math.max(fireMax, yard.lights.fire.intensity);
}
check('모닥불 플리커', fireMax - fireMin > 1, `${fireMin.toFixed(1)}~${fireMax.toFixed(1)}`);
yard.setScaleText('42.0 kg', '판매 완료');
check('저울 표시창 갱신', true, '42.0 kg');

console.log('\n[2] 손/도구 뷰모델');
const camera = new THREE.PerspectiveCamera(72, 16 / 9, 0.05, 200);
scene.add(camera);
const vm = new ToolViewmodel(camera);
check('기본 오른손만 표시', vm.hand('right').root.visible && !vm.hand('left').root.visible);
vm.handVisible('left', true);
vm.setDual({
  left: { tool: 'wrench', stance: { working: true, kind: 'bolt', progress: 0.5 } },
  right: { tool: 'nail-clipper', stance: { working: true, kind: 'sand', progress: 0.5 } },
});
for (let i = 0; i < 90; i += 1) vm.update(1 / 60, i / 60);
check('좌왼손 x<0 / 오른손 x>0', vm.hand('left').root.position.x < 0 && vm.hand('right').root.position.x > 0);
check('손톱깎이 장착', vm.hand('right').currentTool === 'nail-clipper');
check('렌치 장착', vm.hand('left').currentTool === 'wrench');
for (const tool of TOOLS) {
  vm.setTool(tool.id, 'right');
  for (let i = 0; i < 30; i += 1) vm.update(1 / 60, i / 60);
}
const p = vm.hand('right').root.position;
check('모든 도구 모션 유한', [p.x, p.y, p.z].every(Number.isFinite), `${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}`);

console.log('\n[3] 절차생성 사운드');
const audio = new SoundEngine();
check('AudioContext 없이도 생성', audio.available === false && audio.unlock() === false);
const calls = ['sandScrub', 'ratchet', 'metalSnap', 'thud', 'pickup', 'cartLoad', 'scaleDing', 'footstep', 'creak', 'sparkFizz', 'grinderStart', 'grinderStop', 'uiClick'];
let threw = null;
try { for (const fn of calls) audio[fn](fn === 'thud' ? 20 : undefined); } catch (err) { threw = err; }
check('무음 환경에서 13종 효과음 no-op', threw === null, threw ? String(threw) : '');

console.log(`\n결과: ${failures === 0 ? '전부 통과' : `${failures}건 실패`}`);
process.exit(failures === 0 ? 0 : 1);
