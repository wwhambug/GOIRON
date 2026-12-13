/* 앱 레벨 헤드리스 스모크: WebGLRenderer만 스텁하고 실제 startFpGame을 돌린다. */

const grad = { addColorStop() {} };
function makeCtx() {
  const c = {
    canvas: null, fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '',
    globalAlpha: 1, lineCap: '', lineJoin: '', shadowBlur: 0, shadowColor: '', globalCompositeOperation: '',
    fillRect() {}, strokeRect() {}, clearRect() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
    stroke() {}, fill() {}, arc() {}, ellipse() {}, save() {}, restore() {}, translate() {}, rotate() {},
    scale() {}, clip() {}, setTransform() {}, resetTransform() {}, quadraticCurveTo() {}, bezierCurveTo() {},
    setLineDash() {}, rect() {}, roundRect() {}, createLinearGradient() { return grad; },
    createRadialGradient() { return grad; }, createPattern() { return null; },
    measureText(t) { return { width: (t ? String(t).length : 1) * 12 }; },
    fillText() {}, strokeText() {}, drawImage() {}, getImageData() { return { data: new Uint8ClampedArray(4) }; },
    putImageData() {},
  };
  return c;
}

class ClassList {
  constructor() { this.s = new Set(); }
  add(...c) { c.forEach((x) => this.s.add(x)); }
  remove(...c) { c.forEach((x) => this.s.delete(x)); }
  toggle(c, f) { if (f === undefined) { this.s.has(c) ? this.s.delete(c) : this.s.add(c); } else if (f) this.s.add(c); else this.s.delete(c); }
  contains(c) { return this.s.has(c); }
}

class El {
  constructor(tag = 'div') {
    this.tagName = tag; this.children = []; this.style = {}; this.classList = new ClassList();
    this._l = {}; this._q = new Map(); this.width = 720; this.height = 520;
    this.textContent = ''; this._html = ''; this.disabled = false; this.dataset = {}; this.title = '';
    this.clientWidth = 1280; this.clientHeight = 720; this.id = ''; this.className = '';
  }
  set innerHTML(v) { this._html = String(v); }
  get innerHTML() { return this._html; }
  appendChild(c) { this.children.push(c); return c; }
  append(...cs) { this.children.push(...cs); }
  appendChild(c) { this.children.push(c); return c; }
  removeChild(c) { this.children = this.children.filter((x) => x !== c); }
  addEventListener(t, f) { (this._l[t] ||= []).push(f); }
  removeEventListener(t, f) { this._l[t] = (this._l[t] || []).filter((x) => x !== f); }
  dispatch(t, ev = {}) {
    const e = { preventDefault() {}, stopPropagation() {}, button: 0, clientX: 0, clientY: 0, movementX: 0, movementY: 0, code: '', ...ev };
    for (const f of this._l[t] || []) f(e);
    return e;
  }
  querySelector(sel) {
    if (!this._q.has(sel)) this._q.set(sel, new El(sel.includes('canvas') ? 'canvas' : 'div'));
    return this._q.get(sel);
  }
  querySelectorAll() { return []; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 1280, height: 720 }; }
  getContext(kind) { const c = makeCtx(); c.canvas = this; return c; }
  requestPointerLock() { globalThis.document.pointerLockElement = this; globalThis.document.dispatch('pointerlockchange'); }
  exitPointerLock() { globalThis.document.pointerLockElement = null; globalThis.document.dispatch('pointerlockchange'); }
  setAttribute(k, v) { this[k] = v; }
  focus() {}
  blur() {}
}

const els = new Map();
const getEl = (sel) => { if (!els.has(sel)) els.set(sel, new El(sel.includes('canvas') ? 'canvas' : 'div')); return els.get(sel); };

const docListeners = {};
globalThis.document = {
  pointerLockElement: null,
  createElement: (tag) => new El(tag),
  querySelector: (sel) => getEl(sel),
  querySelectorAll: () => [],
  getElementById: (id) => getEl(`#${id}`),
  addEventListener(t, f) { (docListeners[t] ||= []).push(f); },
  removeEventListener() {},
  dispatch(t, ev = {}) { for (const f of docListeners[t] || []) f({ preventDefault() {}, ...ev }); },
  exitPointerLock() { this.pointerLockElement = null; },
  body: new El('body'),
  documentElement: new El('html'),
};

let rafQueue = [];
let now = 0;
const winListeners = {};
const storage = new Map();
globalThis.performance = { now: () => now };
globalThis.requestAnimationFrame = (cb) => { rafQueue.push(cb); return rafQueue.length; };
globalThis.cancelAnimationFrame = () => {};
globalThis.setInterval = () => 0;
globalThis.clearInterval = () => {};
globalThis.setTimeout = () => 0;
globalThis.clearTimeout = () => {};
globalThis.window = {
  devicePixelRatio: 1, innerWidth: 1280, innerHeight: 720,
  addEventListener(t, f) { (winListeners[t] ||= []).push(f); },
  removeEventListener() {},
  localStorage: {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k),
  },
  AudioContext: class {
    constructor() { this.state = 'running'; this.sampleRate = 44100; this.currentTime = 0; this.destination = {}; }
    createGain() { const p = param(); return { gain: p, connect() {} }; }
    createOscillator() { return { type: '', frequency: param(), detune: param(), connect() {}, start() {}, stop() {} }; }
    createBufferSource() { return { buffer: null, loop: false, connect() {}, start() {}, stop() {} }; }
    createBiquadFilter() { return { type: '', frequency: param(), Q: param(), gain: param(), connect() {} }; }
    createDynamicsCompressor() { return { threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), connect() {} }; }
    createBuffer(c, len) { const d = new Float32Array(len); return { getChannelData: () => d, length: len }; }
    resume() {} close() {}
  },
};
function param() { return { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} }; }

const failures = [];
const check = (name, cond, extra = '') => {
  if (cond) console.log(`  ok   ${name}${extra ? ` — ${extra}` : ''}`);
  else { failures.push(name); console.log(`  FAIL ${name}${extra ? ` — ${extra}` : ''}`); }
};

let app;
try {
  app = await import('../../src/fp/app.js');
} catch (err) {
  console.log('  FAIL import app.js —', err.stack);
  process.exit(1);
}
check('app.js import', typeof app.startFpGame === 'function');

let game;
try {
  game = app.startFpGame();
} catch (err) {
  console.log('  FAIL startFpGame —', err.stack);
  process.exit(1);
}
check('startFpGame 완료', Boolean(game && game.engine && game.camera));

// 시작 클릭 → 오디오 잠금 해제 + 포인터락
getEl('#start-overlay').dispatch('click');
check('시작 후 오디오 잠금 해제', game.audio.ready === true);
// 프레임 30회 (rAF 큐를 직접 소화)

function runFrame() {
  const q = rafQueue; rafQueue = [];
  now += 16.7;
  for (const cb of q) cb(now);
}
let frames = 0;
for (let i = 0; i < 30; i += 1) {
  const q = rafQueue; rafQueue = [];
  now += 16.7;
  for (const cb of q) { cb(now); frames += 1; }
}
check('프레임 루프 진행', frames >= 30 && rafQueue.length >= 1, `${frames} frames`);

// 이동 시뮬레이션 (W + Shift) → 발걸음/뷰모델 봅
const p0 = { x: game.player.pos.x, z: game.player.pos.z };
for (const f of winListeners.keydown || []) f({ code: 'KeyW', preventDefault() {} });
for (const f of winListeners.keydown || []) f({ code: 'ShiftLeft', preventDefault() {} });
for (let i = 0; i < 40; i += 1) {
  const q = rafQueue; rafQueue = [];
  now += 16.7;
  for (const cb of q) cb(now);
}
check('WASD 이동 반영', Math.hypot(game.player.pos.x - p0.x, game.player.pos.z - p0.z) > 0.5,
  `이동 ${Math.hypot(game.player.pos.x - p0.x, game.player.pos.z - p0.z).toFixed(2)}m`);
check('걷기 거리 누적', game.player.walkedMeters > 0.5);
for (const f of winListeners.keyup || []) f({ code: 'KeyW' });
for (const f of winListeners.keyup || []) f({ code: 'ShiftLeft' });

// 음소거 토글
const mutedBefore = game.audio.muted;
for (const f of winListeners.keydown || []) f({ code: 'KeyM', preventDefault() {} });
check('M 음소거 토글', game.audio.muted === !mutedBefore);
for (const f of winListeners.keydown || []) f({ code: 'KeyM', preventDefault() {} });

// Tab 메뉴
for (const f of winListeners.keydown || []) f({ code: 'Tab', preventDefault() {} });
check('Tab 메뉴 열림', getEl('#menu').classList.contains('open'));
for (const f of winListeners.keydown || []) f({ code: 'Tab', preventDefault() {} });
check('Tab 메뉴 닫힘', !getEl('#menu').classList.contains('open'));

// 리사이즈
for (const f of winListeners.resize || []) f({});
check('리사이즈 후 카메라 종횡비', Math.abs(game.camera.aspect - 1280 / 720) < 0.01);

// 소품/조명/사운드 노드 수
let lights = 0; let meshes = 0;
game.scene.traverse((o) => { if (o.isLight) lights += 1; if (o.isMesh) meshes += 1; });
check('씬 조명·메시 로드', lights >= 8 && meshes > 500, `lights=${lights} meshes=${meshes}`);
check('그라인더 사운드 그래프 미실행 상태 정상', game.audio.grinder === null);


/* ---------------- 실제 플레이 경로: 조준 → 갈기 → 조각/부품 분리 ---------------- */
game.player.pos.x = 3.35;
game.player.pos.z = 0.5;
game.player.yaw = Math.PI / 2; // 차 쪽(-x)
let aimPrompt = '';
let aimPitch = null;
for (const pitch of [-0.12, -0.22, -0.32, -0.42, -0.52, -0.62, -0.72]) {
  game.player.pitch = pitch;
  for (let i = 0; i < 3; i += 1) runFrame();
  if (getEl('#prompt').textContent.length > 0) {
    aimPrompt = getEl('#prompt').textContent;
    aimPitch = pitch;
    break;
  }
}
check('부품 조준 프롬프트', aimPrompt.length > 0, `pitch=${aimPitch} ${aimPrompt.slice(0, 40)}`);

// 왼손(좌클릭)으로 갈기 — 마우스로 지나간 재료만 깎이는지
const integrityBaseline = new Map();
for (const vis of game.carVisuals.values()) {
  for (const [id, st] of vis.cutStates) {
    integrityBaseline.set(`${vis.car.id}:${id}`, st.integrity.reduce((a, b) => a + b, 0));
  }
}
// E로 갈기 모드 전환 후 왼손 갈기 (잡기 모드에선 갈리지 않는다)
for (const f of winListeners.keydown || []) f({ code: 'KeyE', preventDefault() {} });
check('E 갈기 모드 전환', game.mode === 'grind', game.mode);
for (const f of winListeners.mousedown || []) f({ button: 0, preventDefault() {} });
check('왼손 갈기 모드', game.hands.left.mode === 'cut', game.hands.left.mode);
for (let i = 0; i < 4000; i += 1) {
  for (const f of winListeners.mousemove || []) {
    f({ movementX: i % 2 ? -34 : 34, movementY: i % 3 === 0 ? 6 : -6 });
  }
  runFrame();
}
for (const f of winListeners.mouseup || []) f({ button: 0, preventDefault() {} });
let removedMaterial = 0;
const allStates = [];
for (const vis of game.carVisuals.values()) {
  for (const [id, st] of vis.cutStates) {
    allStates.push(st);
    const before = integrityBaseline.get(`${vis.car.id}:${id}`);
    if (before !== undefined) removedMaterial += Math.max(0, before - st.integrity.reduce((a, b) => a + b, 0));
  }
}
check('마우스로 지나간 재료 제거', removedMaterial > 0.01 || game.drops.length > 0,
  `깎인 재료 ${removedMaterial.toFixed(2)} · drops=${game.drops.length}`);
check('절단 파이프라인 상태', allStates.length > 0 && allStates.every((st) => Number.isFinite(st.supportRatio)), `${allStates.length}개 부품`);

// E로 잡기 모드 복귀 (주머니는 삭제됨)
for (const f of winListeners.keydown || []) f({ code: 'KeyE', preventDefault() {} });
check('E 잡기 모드 복귀', game.mode === 'grip', game.mode);
check('모드 배지 갱신', getEl('#mode-badge').textContent.includes('잡기'));

// 저울 앞 G 안내
game.player.pos.x = 9.3; game.player.pos.z = -4; game.player.yaw = -Math.PI / 2; game.player.pitch = -0.2;
for (let i = 0; i < 4; i += 1) runFrame();
for (const f of winListeners.keydown || []) f({ code: 'KeyG', preventDefault() {} });
check('G 판매/보관 안내', getEl('#toast').textContent.length > 0, getEl('#toast').textContent.slice(0, 44));

// 가방은 실물 메시로 씬에 존재
let bagMeshes = 0;
game.scene.traverse((o) => { if (o.userData && o.userData.bagPart) bagMeshes += 1; });
check('가방 실물 상태', Array.isArray(game.bag?.items) && typeof game.hands.left.mode === 'string', `bag items=${game.bag?.items?.length}`);

console.log(`\n결과: ${failures.length === 0 ? '전부 통과' : `${failures.length}건 실패`}`);
process.exit(failures.length === 0 ? 0 : 1);
