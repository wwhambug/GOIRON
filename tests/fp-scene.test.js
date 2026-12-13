import assert from 'node:assert/strict';
import test from 'node:test';

import * as THREE from 'three';

/* ------------------------------------------------------------------ */
/* 최소 DOM 목 (world.js의 캔버스 텍스처/Sprite용)                      */
/* ------------------------------------------------------------------ */

function mockCtx() {
  const grad = { addColorStop() {} };
  const ctx = {
    canvas: null, fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '',
    textBaseline: '', globalAlpha: 1, lineCap: '', lineJoin: '', shadowBlur: 0, shadowColor: '',
    fillRect() {}, strokeRect() {}, clearRect() {}, beginPath() {}, closePath() {}, moveTo() {},
    lineTo() {}, stroke() {}, fill() {}, arc() {}, save() {}, restore() {}, translate() {},
    rotate() {}, scale() {}, clip() {}, setTransform() {}, quadraticCurveTo() {}, bezierCurveTo() {},
    createLinearGradient() { return grad; }, createRadialGradient() { return grad; },
    createPattern() { return null; },
    ellipse() {},
    measureText(t) { return { width: (t ? String(t).length : 1) * 20 }; },
    fillText() {}, strokeText() {}, drawImage() {},
    getImageData() { return { data: new Uint8ClampedArray(4) }; }, putImageData() {},
  };
  return ctx;
}

function mockElement(tag) {
  const el = {
    tagName: tag, width: 1, height: 1, style: {},
    getContext() { const c = mockCtx(); c.canvas = el; return c; },
    addEventListener() {}, removeEventListener() {}, appendChild() {}, removeChild() {},
    getBoundingClientRect() { return { left: 0, top: 0, width: 1280, height: 720 }; },
    toDataURL() { return 'data:,'; },
  };
  return el;
}

globalThis.document = { createElement: mockElement, getElementById: () => mockElement('div') };
globalThis.window = {
  devicePixelRatio: 1, innerWidth: 1280, innerHeight: 720,
  addEventListener() {}, removeEventListener() {},
};

const { buildYard, YARD_BOUNDS } = await import('../src/fp/world.js');
const { ToolViewmodel, TOOL_VIEW_META } = await import('../src/fp/viewmodel.js');
const { TOOL_BUILDERS } = await import('../src/fp/handRig.js');
const { SoundEngine } = await import('../src/fp/sound.js');

/* ------------------------------------------------------------------ */
/* 맵                                                                  */
/* ------------------------------------------------------------------ */

test('world: 해질녘 폐차장이 필수 시설·조명과 함께 조립된다', () => {
  const scene = new THREE.Scene();
  const yard = buildYard(scene);

  assert.equal(yard.bounds, YARD_BOUNDS);
  assert.ok(yard.colliders.length >= 20, `colliders=${yard.colliders.length}`);
  assert.ok(yard.stations.sell && yard.stations.warehouse && yard.stations.npc);

  // 브리프의 필수 소품들
  for (const name of [
    'dusk-sky', 'dusk-sun', 'dirt-ground', 'concrete-pad', 'gantry-crane',
    'fire-barrel', 'fire-embers', 'work-lamp', 'scale-station', 'cart-return',
    'workbench', 'warehouse', 'wang-gochul', 'horizon',
  ]) {
    assert.ok(yard.group.getObjectByName(name) || scene.getObjectByName(name), `${name} 없음`);
  }

  // 조명: 태양(그림자) + 모닥불 포인트 + 작업등 스포트 3 + 작업대 램프
  const lights = [];
  scene.traverse((o) => { if (o.isLight) lights.push(o); });
  assert.equal(lights.filter((l) => l.isDirectionalLight && l.castShadow).length, 1);
  assert.ok(lights.filter((l) => l.isPointLight).length >= 2, '모닥불/작업대 포인트 라이트');
  assert.equal(lights.filter((l) => l.isSpotLight).length, 3, '작업등 스포트라이트 3');
  assert.ok(yard.lights.fire.isPointLight);
  assert.equal(yard.lights.lamps.length, 3);

  // 차·저울 위치는 기존 계약 그대로
  assert.ok(yard.carStand.equals(new THREE.Vector3(0, 0.34, 0.5)));
  assert.equal(yard.carSlots.length, 5, '무한 입고용 차 슬롯 5개');
  assert.ok(yard.carSlots.every((s) => s.pos.isVector3 && Number.isFinite(s.rotY)));
  assert.equal(yard.stations.sell.pos.x, 10.5);

  // 모든 콜라이더가 유한하고 뒤집히지 않음
  for (const c of yard.colliders) {
    assert.ok(Number.isFinite(c.minX) && c.minX < c.maxX, JSON.stringify(c));
    assert.ok(Number.isFinite(c.minZ) && c.minZ < c.maxZ, JSON.stringify(c));
  }

  // 텍스처가 붙은 바닥/패드
  assert.ok(yard.group.getObjectByName('concrete-pad').material.map);
});

test('world: 모닥불·작업등·크레인이 프레임마다 살아 움직인다 (NaN 없음)', () => {
  const scene = new THREE.Scene();
  const yard = buildYard(scene);
  const fire = yard.lights.fire;
  const lamp = yard.lights.lamps[0];
  const intensities = new Set();
  const lampIntensities = new Set();
  for (let i = 0; i < 40; i += 1) {
    yard.update(1 / 60, i / 60);
    assert.ok(Number.isFinite(fire.intensity) && fire.intensity > 0, `fire=${fire.intensity}`);
    assert.ok(Number.isFinite(lamp.intensity) && lamp.intensity > 0, `lamp=${lamp.intensity}`);
    intensities.add(fire.intensity.toFixed(3));
    lampIntensities.add(lamp.intensity.toFixed(3));
  }
  assert.ok(intensities.size > 5, '모닥불이 깜박인다');
  assert.ok(lampIntensities.size > 1, '작업등이 미세하게 흔들린다');

  const embers = yard.group.getObjectByName('fire-embers');
  const pos = embers.geometry.attributes.position.array;
  assert.ok(!Array.from(pos).some((v) => !Number.isFinite(v)), '불티 좌표 NaN');

  // 갠트리 트롤리가 좌우로 움직인다
  const trolley = yard.group.getObjectByName('gantry-trolley');
  const before = trolley.position.x;
  for (let i = 0; i < 120; i += 1) yard.update(1 / 60, 2 + i / 60);
  assert.notEqual(trolley.position.x, before);
});

test('world: 저울 표시창 텍스트를 판매 무게로 바꿀 수 있다', () => {
  const scene = new THREE.Scene();
  const yard = buildYard(scene);
  assert.equal(typeof yard.setScaleText, 'function');
  const display = yard.props.scale.children.find((c) => c.material && c.material.emissiveMap);
  assert.ok(display, '표시창 메시');
  const before = display.material.emissiveMap.version;
  assert.doesNotThrow(() => yard.setScaleText('37.5 kg', '판매 완료'));
  assert.ok(display.material.emissiveMap.version > before, '텍스처가 갱신된다');
});

/* ------------------------------------------------------------------ */
/* 손/도구 뷰모델                                                       */
/* ------------------------------------------------------------------ */

test('viewmodel: 모든 도구(손톱깎이 포함)가 장착되고 모션이 NaN 없이 돈다', () => {
  const camera = new THREE.PerspectiveCamera(72, 16 / 9, 0.05, 200);
  const vm = new ToolViewmodel(camera);
  const tools = ['nail-clipper', 'tweezers', 'wrench', 'grinder', 'hydraulic', 'crane', 'shredder'];
  for (const id of Object.keys(TOOL_BUILDERS)) {
    assert.ok(TOOL_VIEW_META[id] || id === 'nailclipper', `메타 없음: ${id}`);
  }
  for (const tool of tools) {
    assert.equal(vm.setTool(tool), tool);
    for (const stance of [
      { moving: true, running: true },
      { working: true, kind: 'sand', progress: 0.4 },
      { working: true, kind: 'bolt', progress: 0.8 },
      { working: true, kind: 'pull', progress: 0.5 },
      { working: true, kind: 'hold', progress: 0.9 },
    ]) {
      vm.setStance(stance);
      for (let i = 0; i < 20; i += 1) vm.update(1 / 60, i / 60);
      const p = vm.hand('right').root.position;
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z), `${tool} ${JSON.stringify(p)}`);
    }
  }
});

test('viewmodel: 양손에 서로 다른 도구·자세를 줄 수 있다 (좌클릭/우클릭 확장점)', () => {
  const camera = new THREE.PerspectiveCamera(72, 16 / 9, 0.05, 200);
  const vm = new ToolViewmodel(camera);
  assert.equal(vm.hand('left').root.visible, false, '기본은 오른손만');

  vm.handVisible('left', true);
  vm.setDual({
    left: { tool: 'wrench', stance: { working: true, kind: 'bolt', progress: 0.6 } },
    right: { tool: 'nail-clipper', stance: { working: true, kind: 'sand', progress: 0.3 } },
  });
  assert.equal(vm.hand('left').currentTool, 'wrench');
  assert.equal(vm.hand('right').currentTool, 'nail-clipper');

  for (let i = 0; i < 30; i += 1) vm.update(1 / 60, i / 60);
  const left = vm.hand('left').root.position;
  const right = vm.hand('right').root.position;
  assert.ok(left.x < 0 && right.x > 0, '좌우로 갈라진 자세');
  for (const v of [left.x, left.y, left.z, right.x, right.y, right.z]) {
    assert.ok(Number.isFinite(v), `NaN pose ${v}`);
  }

  // 모르는 도구는 맨손으로 안전하게 떨어진다
  assert.equal(vm.setTool('plasma-cutter', 'left'), 'bare');
  assert.equal(vm.hand('left').root.visible, true);
  vm.update(1 / 60, 1);
});

/* ------------------------------------------------------------------ */
/* 절차생성 사운드                                                      */
/* ------------------------------------------------------------------ */

function fakeParam() {
  return {
    value: 0,
    setValueAtTime(v) { this.value = v; return this; },
    linearRampToValueAtTime(v) { this.value = v; return this; },
    exponentialRampToValueAtTime(v) { this.value = v; return this; },
    setTargetAtTime(v) { this.value = v; return this; },
    cancelScheduledValues() { return this; },
  };
}

function installFakeAudio() {
  const counts = { osc: 0, buffer: 0, gain: 0 };
  class FakeContext {
    constructor() {
      this.state = 'running';
      this.sampleRate = 44100;
      this._t = 0;
      this.destination = {};
      this._counts = counts;
    }
    get currentTime() { return this._t; }
    resume() { this.state = 'running'; }
    close() { this.state = 'closed'; }
    createGain() { counts.gain += 1; return { gain: fakeParam(), connect() {} }; }
    createOscillator() {
      counts.osc += 1;
      return { type: '', frequency: fakeParam(), detune: fakeParam(), connect() {}, start() {}, stop() {} };
    }
    createBufferSource() {
      counts.buffer += 1;
      return { buffer: null, loop: false, playbackRate: fakeParam(), connect() {}, start() {}, stop() {} };
    }
    createBiquadFilter() { return { type: '', frequency: fakeParam(), Q: fakeParam(), gain: fakeParam(), connect() {} }; }
    createDynamicsCompressor() {
      return { threshold: fakeParam(), knee: fakeParam(), ratio: fakeParam(), attack: fakeParam(), release: fakeParam(), connect() {} };
    }
    createBuffer(channels, len, rate) {
      const data = new Float32Array(len);
      return { length: len, sampleRate: rate, numberOfChannels: channels, getChannelData: () => data };
    }
  }
  return { FakeContext, counts };
}

test('sound: AudioContext가 없으면 조용히 무시한다 (Node/미제스처)', () => {
  const engine = new SoundEngine();
  assert.equal(engine.available, false);
  assert.equal(engine.unlock(), false);
  assert.equal(engine.ready, false);
  for (const fn of ['sandScrub', 'ratchet', 'metalSnap', 'thud', 'pickup', 'cartLoad', 'scaleDing', 'footstep', 'creak', 'sparkFizz', 'uiClick', 'grinderStart', 'grinderStop']) {
    assert.doesNotThrow(() => engine[fn](), fn);
  }
  assert.equal(engine.toggleMuted(), true);
  assert.equal(engine.toggleMuted(), false);
  engine.dispose();
});

test('sound: 첫 제스처에서 열리고, 음소거·그라인더·효과음이 안전하게 동작한다', () => {
  const { FakeContext, counts } = installFakeAudio();
  globalThis.window.AudioContext = FakeContext;

  const engine = new SoundEngine();
  assert.equal(engine.unlock(), true);
  assert.equal(engine.ready, true);
  assert.ok(engine.master, '마스터 게인');
  assert.ok(engine._noiseBuf, '노이즈 버퍼 1회 생성');

  engine.sandScrub(1);
  const afterFirst = counts.buffer;
  engine.sandScrub(1); // 20ms 제한
  assert.equal(counts.buffer, afterFirst, '연속 사포질은 레이트 리밋');
  engine.ctx._t += 0.05;
  engine.sandScrub(1);
  assert.ok(counts.buffer > afterFirst, '간격이 지나면 다시 긁는다');

  assert.doesNotThrow(() => {
    engine.ratchet();
    engine.metalSnap(85);
    engine.thud(85);
    engine.pickup();
    engine.cartLoad();
    engine.scaleDing();
    engine.footstep('concrete');
    engine.footstep('dirt');
    engine.creak();
    engine.sparkFizz();
    engine.uiClick();
  });

  // 그라인더 루프: 시작/레벨/정지
  assert.doesNotThrow(() => {
    engine.grinderStart();
    engine.grinderLevel(1);
    engine.grinderStop();
  });
  assert.equal(engine.grinder, null);

  // 음소거 → 마스터 게인 0, 효과음 no-op
  engine.setMuted(true);
  assert.equal(engine.muted, true);
  const whileMuted = counts.buffer;
  engine.sandScrub(1);
  engine.ctx._t += 0.2;
  engine.sandScrub(1);
  assert.equal(counts.buffer, whileMuted, '음소거 중엔 소리를 만들지 않는다');
  assert.equal(engine.toggleMuted(), false);
  assert.equal(engine.muted, false);

  engine.dispose();
  assert.equal(engine.unlocked, false);
  delete globalThis.window.AudioContext;
});
