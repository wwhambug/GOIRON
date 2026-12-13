/**
 * 폐차장 맵 — 해질녘 분위기의 1인칭 현장.
 *
 * 바닥(흙+콘크리트 패드·줄눈·오일 얼룩), 녹슨 함석 펜스, 오버헤드 갠트리 크레인,
 * 작업대·공구함, 드럼통 모닥불(깜박이는 포인트 라이트), 작업등 스포트라이트,
 * 타이어 더미·폐차 적재 실루엣, 저울 판매대·수레 반납존, 창고, 왕고철 NPC.
 *
 * 콜라이더(AABB)와 상호작용 지점(stations)을 함께 반환한다.
 * 좌표: 차는 원점, +X 동쪽(판매대), -X 서쪽(창고), 단위 미터.
 */

import * as THREE from 'three';

export const YARD_BOUNDS = { minX: -17, maxX: 17, minZ: -12, maxZ: 12 };

const DUSK = {
  zenith: new THREE.Color(0x2a3152),
  mid: new THREE.Color(0x8a5f74),
  horizon: new THREE.Color(0xe08c52),
  sun: new THREE.Color(0xffb877),
  fog: new THREE.Color(0xb87a5c),
};

/* ------------------------------------------------------------------ */
/* 텍스처/재질 헬퍼                                                     */
/* ------------------------------------------------------------------ */

function canvasTexture(draw, w = 256, h = 256) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const materialCache = new Map();
function std(color, { rough = 0.85, metal = 0.12, emissive = 0x000000, emissiveIntensity = 0, side = THREE.FrontSide } = {}) {
  const key = `${color}|${rough}|${metal}|${emissive}|${emissiveIntensity}|${side}`;
  let m = materialCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color, roughness: rough, metalness: metal, emissive, emissiveIntensity, side,
    });
    materialCache.set(key, m);
  }
  return m;
}

function signMesh(text, { w = 2.2, h = 0.62, bg = '#f2b705', fg = '#241d05', font = 0.52 } = {}) {
  const tex = canvasTexture((ctx, cw, ch) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cw, ch);
    ctx.strokeStyle = fg;
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, cw - 10, ch - 10);
    ctx.fillStyle = fg;
    ctx.font = `900 ${Math.floor(ch * font)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cw / 2, ch / 2 + 2);
  }, 512, 144);
  return new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, transparent: true }),
  );
}

function box(w, h, d, color, { x = 0, y = null, z = 0, rough = 0.9, metal = 0.15, rx = 0, ry = 0, rz = 0 } = {}) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), std(color, { rough, metal }));
  mesh.position.set(x, y ?? h / 2, z);
  mesh.rotation.set(rx, ry, rz);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function cyl(rt, rb, h, color, { x = 0, y = null, z = 0, seg = 12, rough = 0.7, metal = 0.4, rx = 0, ry = 0, rz = 0 } = {}) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), std(color, { rough, metal }));
  mesh.position.set(x, y ?? h / 2, z);
  mesh.rotation.set(rx, ry, rz);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function aabb(cx, cz, w, d) {
  return { minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2 };
}

/** 결정적 의사난수 (맵 장식 배치 고정용). */
function seeded(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/* ------------------------------------------------------------------ */
/* 텍스처 생성                                                          */
/* ------------------------------------------------------------------ */

function dirtTexture() {
  return canvasTexture((ctx, w, h) => {
    ctx.fillStyle = '#5e5445';
    ctx.fillRect(0, 0, w, h);
    const rnd = seeded(42);
    for (let i = 0; i < 4200; i += 1) {
      const g = 70 + Math.floor(rnd() * 74);
      ctx.fillStyle = `rgb(${g + 16},${g},${g - 20})`;
      ctx.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 3, 2 + rnd() * 3);
    }
    for (let i = 0; i < 46; i += 1) {
      ctx.fillStyle = `rgba(26,22,16,${0.22 + rnd() * 0.22})`;
      ctx.beginPath();
      ctx.ellipse(rnd() * w, rnd() * h, 8 + rnd() * 34, 5 + rnd() * 18, rnd() * 3, 0, 7);
      ctx.fill();
    }
    // 마른 잡초/풀 포기
    for (let i = 0; i < 60; i += 1) {
      const x = rnd() * w;
      const y = rnd() * h;
      ctx.strokeStyle = `rgba(${92 + rnd() * 40},${104 + rnd() * 30},${58 + rnd() * 26},0.55)`;
      ctx.lineWidth = 1;
      for (let k = 0; k < 3; k += 1) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (rnd() - 0.5) * 8, y - 4 - rnd() * 8);
        ctx.stroke();
      }
    }
  }, 512, 512);
}

function concreteTexture() {
  return canvasTexture((ctx, w, h) => {
    const rnd = seeded(91);
    ctx.fillStyle = '#7b756a';
    ctx.fillRect(0, 0, w, h);
    // 골재 알갱이
    for (let i = 0; i < 12000; i += 1) {
      const g = 92 + Math.floor(rnd() * 58);
      ctx.fillStyle = `rgba(${g},${g - 5},${g - 14},${0.18 + rnd() * 0.4})`;
      ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2.6, 1 + rnd() * 2.6);
    }
    // 얼룩
    for (let i = 0; i < 46; i += 1) {
      const x = rnd() * w;
      const y = rnd() * h;
      const r = 14 + rnd() * 70;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(44,40,34,0.2)');
      g.addColorStop(1, 'rgba(44,40,34,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // 오일 얼룩
    for (let i = 0; i < 9; i += 1) {
      const x = rnd() * w;
      const y = rnd() * h;
      const rx = 18 + rnd() * 62;
      const ry = 10 + rnd() * 34;
      ctx.fillStyle = `rgba(16,14,12,${0.4 + rnd() * 0.3})`;
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, rnd() * 3, 0, 7);
      ctx.fill();
      ctx.strokeStyle = 'rgba(96,72,50,0.28)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(x, y, rx * 1.12, ry * 1.18, rnd() * 3, 0, 7);
      ctx.stroke();
    }
    // 균열
    ctx.strokeStyle = 'rgba(34,30,26,0.55)';
    for (let i = 0; i < 12; i += 1) {
      let x = rnd() * w;
      let y = rnd() * h;
      ctx.lineWidth = 1 + rnd() * 1.6;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 0; k < 5; k += 1) {
        x += (rnd() - 0.5) * 90;
        y += (rnd() - 0.5) * 90;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    // 콘크리트 구획선 (슬래브 줄눈)
    ctx.strokeStyle = 'rgba(28,26,22,0.62)';
    ctx.lineWidth = 6;
    for (let i = 1; i < 6; i += 1) {
      ctx.beginPath();
      ctx.moveTo((i * w) / 6, 0);
      ctx.lineTo((i * w) / 6, h);
      ctx.stroke();
    }
    for (let i = 1; i < 4; i += 1) {
      ctx.beginPath();
      ctx.moveTo(0, (i * h) / 4);
      ctx.lineTo(w, (i * h) / 4);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(226,214,186,0.16)';
    ctx.lineWidth = 2;
    for (let i = 1; i < 6; i += 1) {
      ctx.beginPath();
      ctx.moveTo((i * w) / 6 + 4, 0);
      ctx.lineTo((i * w) / 6 + 4, h);
      ctx.stroke();
    }
    // 노란 통행선 (닳은 페인트)
    for (let k = 0; k < 22; k += 1) {
      ctx.fillStyle = `rgba(214,168,54,${0.2 + rnd() * 0.4})`;
      ctx.fillRect(rnd() * w, h * 0.515 + (rnd() - 0.5) * 8, 18 + rnd() * 40, 5 + rnd() * 4);
    }
    // 타이어 자국
    ctx.strokeStyle = 'rgba(22,20,18,0.22)';
    ctx.lineWidth = 14;
    for (let i = 0; i < 4; i += 1) {
      ctx.beginPath();
      ctx.arc(rnd() * w, h + 40, h * 0.6 + i * 40, Math.PI * 1.05, Math.PI * 1.65);
      ctx.stroke();
    }
  }, 1024, 1024);
}

function corrugatedTexture() {
  return canvasTexture((ctx, w, h) => {
    const rnd = seeded(17);
    ctx.fillStyle = '#6d5744';
    ctx.fillRect(0, 0, w, h);
    // 골판지(함석) 세로 골
    for (let x = 0; x < w; x += 1) {
      const t = (Math.sin((x / w) * Math.PI * 2 * 18) + 1) / 2;
      const g = 74 + t * 52;
      ctx.fillStyle = `rgb(${g + 16},${g},${g - 18})`;
      ctx.fillRect(x, 0, 1, h);
    }
    // 녹 얼룩/흘러내린 자국
    for (let i = 0; i < 90; i += 1) {
      const x = rnd() * w;
      const y = rnd() * h;
      ctx.fillStyle = `rgba(${112 + rnd() * 50},${58 + rnd() * 34},${26 + rnd() * 20},${0.16 + rnd() * 0.4})`;
      ctx.beginPath();
      ctx.ellipse(x, y, 3 + rnd() * 16, 2 + rnd() * 30, 0, 0, 7);
      ctx.fill();
    }
    for (let i = 0; i < 26; i += 1) {
      const x = rnd() * w;
      ctx.fillStyle = `rgba(120,64,30,${0.12 + rnd() * 0.24})`;
      ctx.fillRect(x, rnd() * h * 0.4, 1 + rnd() * 3, 40 + rnd() * 150);
    }
    // 볼트 자국
    for (let i = 0; i < 30; i += 1) {
      ctx.fillStyle = 'rgba(38,32,26,0.65)';
      ctx.beginPath();
      ctx.arc(rnd() * w, rnd() * h, 2.2, 0, 7);
      ctx.fill();
    }
  }, 256, 256);
}

function hazardTexture() {
  return canvasTexture((ctx, w, h) => {
    ctx.fillStyle = '#191713';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#d8a92a';
    const step = 64;
    for (let x = -h; x < w + h; x += step * 2) {
      ctx.beginPath();
      ctx.moveTo(x, h);
      ctx.lineTo(x + h, 0);
      ctx.lineTo(x + h + step, 0);
      ctx.lineTo(x + step, h);
      ctx.closePath();
      ctx.fill();
    }
    // 닳은 자국
    ctx.fillStyle = 'rgba(25,23,19,0.55)';
    for (let i = 0; i < 40; i += 1) {
      ctx.fillRect(Math.random() * w, Math.random() * h, 4 + Math.random() * 20, 2 + Math.random() * 6);
    }
  }, 256, 128);
}

/* ------------------------------------------------------------------ */
/* 하늘                                                                 */
/* ------------------------------------------------------------------ */

function buildSky(scene, sunDir) {
  // 세로 그라디언트 텍스처를 하늘 돔에 입힌다 (셰이더 컴파일 리스크 없음)
  const skyTex = canvasTexture((ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#232a4a'); // 천정
    g.addColorStop(0.42, '#5f4a68');
    g.addColorStop(0.72, '#b06a63');
    g.addColorStop(0.9, '#e8925a');
    g.addColorStop(1, '#f6b57a'); // 지평선
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // 지평선 근처 옅은 노을 띠
    const band = ctx.createLinearGradient(0, h * 0.78, 0, h);
    band.addColorStop(0, 'rgba(255,170,90,0)');
    band.addColorStop(1, 'rgba(255,190,120,0.35)');
    ctx.fillStyle = band;
    ctx.fillRect(0, h * 0.78, w, h * 0.22);
  }, 8, 512);

  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(150, 32, 20),
    new THREE.MeshBasicMaterial({
      map: skyTex, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
    }),
  );
  sky.name = 'dusk-sky';
  sky.frustumCulled = false;
  scene.add(sky);

  // 해 원반 + 글로우
  const sunGlow = canvasTexture((ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(255,222,170,1)');
    g.addColorStop(0.22, 'rgba(255,186,110,0.85)');
    g.addColorStop(0.55, 'rgba(255,140,70,0.22)');
    g.addColorStop(1, 'rgba(255,120,60,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  }, 128, 128);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: sunGlow, transparent: true, depthWrite: false, fog: false,
    blending: THREE.AdditiveBlending,
  }));
  sprite.name = 'dusk-sun';
  sprite.scale.set(60, 60, 1);
  sprite.position.copy(sunDir.clone().normalize().multiplyScalar(120));
  scene.add(sprite);
  return sky;
}

/* ------------------------------------------------------------------ */
/* 맵 조립                                                              */
/* ------------------------------------------------------------------ */

export function buildYard(scene) {
  const colliders = [];
  const updaters = [];
  const group = new THREE.Group();
  group.name = 'yard';
  scene.add(group);

  const { minX, maxX, minZ, maxZ } = YARD_BOUNDS;

  /* ---------- 하늘/안개/조명 ---------- */
  const sunDir = new THREE.Vector3(-26, 9, -19);
  buildSky(scene, sunDir);
  scene.background = DUSK.fog.clone();
  scene.fog = new THREE.Fog(DUSK.fog, 32, 118);

  const hemi = new THREE.HemisphereLight(0x93a6c8, 0x4a3a2a, 0.45);
  scene.add(hemi);
  const ambient = new THREE.AmbientLight(0x6b5a4c, 0.28);
  scene.add(ambient);

  const sun = new THREE.DirectionalLight(0xffb877, 2.4);
  sun.position.copy(sunDir);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -30;
  sun.shadow.camera.right = 30;
  sun.shadow.camera.top = 26;
  sun.shadow.camera.bottom = -26;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 90;
  sun.shadow.bias = -0.0006;
  scene.add(sun);
  scene.add(sun.target);
  sun.target.position.set(0, 0, 0);

  /* ---------- 바닥: 흙 ---------- */
  const groundTex = dirtTexture();
  groundTex.wrapS = groundTex.wrapT = THREE.RepeatWrapping;
  groundTex.repeat.set(9, 7);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(maxX * 2 + 30, maxZ * 2 + 30),
    new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1, metalness: 0 }),
  );
  ground.name = 'dirt-ground';
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);

  /* ---------- 콘크리트 작업 패드: 줄눈·오일 얼룩·통행선 ---------- */
  const padTex = concreteTexture();
  const pad = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 16),
    new THREE.MeshStandardMaterial({
      map: padTex, roughness: 0.94, metalness: 0.05,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }),
  );
  pad.name = 'concrete-pad';
  pad.rotation.x = -Math.PI / 2;
  pad.position.set(0, 0.012, 0);
  pad.receiveShadow = true;
  group.add(pad);

  // 패드 가장자리 턱 (살짝 도드라진 테두리)
  const curbMat = std(0x6a655c, { rough: 0.95, metal: 0.05 });
  for (const [cx, cz, cw, cd] of [[0, 8.05, 24, 0.18], [0, -8.05, 24, 0.18], [12.05, 0, 0.18, 16], [-12.05, 0, 0.18, 16]]) {
    const curb = new THREE.Mesh(new THREE.BoxGeometry(cw, 0.06, cd), curbMat);
    curb.position.set(cx, 0.03, cz);
    curb.receiveShadow = true;
    group.add(curb);
  }

  // 물웅덩이 (살짝 반짝이는 어두운 판)
  const puddleMat = new THREE.MeshStandardMaterial({
    color: 0x3a414a, roughness: 0.06, metalness: 0.55, transparent: true, opacity: 0.62,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
  for (const [px, pz, rx, rz, rot] of [[-8.6, 1.2, 1.9, 0.9, 0.4], [2.6, -3.6, 2.4, 1.1, -0.3], [-8.9, 3.2, 1.2, 0.7, 1.1]]) {
    const puddle = new THREE.Mesh(new THREE.CircleGeometry(1, 24), puddleMat);
    puddle.position.set(px, 0.022, pz);
    puddle.scale.set(rx, rz, 1);
    puddle.rotation.x = -Math.PI / 2;
    puddle.rotation.z = rot;
    group.add(puddle);
  }

  /* ---------- 녹슨 함석 펜스 + 철제 프레임 ---------- */
  const postMat = std(0x4c565e, { rough: 0.55, metal: 0.7 });
  const baseCorrugated = corrugatedTexture();
  baseCorrugated.wrapS = baseCorrugated.wrapT = THREE.RepeatWrapping;

  const panelMats = [0x8a7156, 0x7c6248, 0x94806a].map((tint, i) => {
    const tex = baseCorrugated.clone();
    tex.needsUpdate = true;
    tex.repeat.set(1.4, 1);
    tex.offset.set(i * 0.33, 0);
    return new THREE.MeshStandardMaterial({
      map: tex, color: tint, roughness: 0.82, metalness: 0.4, side: THREE.DoubleSide,
    });
  });

  const fenceRun = (x0, z0, x1, z1, seed) => {
    const rnd = seeded(seed);
    const len = Math.hypot(x1 - x0, z1 - z0);
    const dirX = (x1 - x0) / len;
    const dirZ = (z1 - z0) / len;
    const segLen = 3.1;
    const segments = Math.max(1, Math.round(len / segLen));
    const step = len / segments;
    const yaw = Math.atan2(x1 - x0, z1 - z0) + Math.PI / 2;

    for (let i = 0; i < segments; i += 1) {
      const t = (i + 0.5) / segments;
      const cx = x0 + (x1 - x0) * t;
      const cz = z0 + (z1 - z0) * t;
      // 몇 칸은 뜯겨 나가고, 몇 칸은 삐뚤어져 있다
      const missing = rnd() < 0.07;
      if (!missing) {
        const panel = new THREE.Mesh(new THREE.PlaneGeometry(step + 0.06, 2.55), panelMats[Math.floor(rnd() * panelMats.length)]);
        panel.position.set(cx, 1.32, cz);
        panel.rotation.y = yaw;
        panel.rotation.x = (rnd() - 0.5) * 0.035;
        panel.rotation.z = (rnd() - 0.5) * 0.03;
        panel.castShadow = true;
        panel.receiveShadow = true;
        group.add(panel);
        // 패널 상단을 누르는 가로 레일
        if (i % 2 === 0) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(step, 0.06, 0.07), postMat);
          rail.position.set(cx, 2.62, cz);
          rail.rotation.y = yaw;
          group.add(rail);
        }
      }
      // 기둥
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.11, 2.75, 0.11), postMat);
      post.position.set(x0 + (x1 - x0) * (i / segments), 1.37, z0 + (z1 - z0) * (i / segments));
      post.castShadow = true;
      group.add(post);
      // 기둥 밑동 콘크리트
      const footing = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.16, 0.3), std(0x6f695f, { rough: 0.95 }));
      footing.position.set(post.position.x, 0.08, post.position.z);
      footing.receiveShadow = true;
      group.add(footing);
    }
    // 맨 끝 기둥
    const endPost = new THREE.Mesh(new THREE.BoxGeometry(0.13, 2.85, 0.13), postMat);
    endPost.position.set(x1, 1.42, z1);
    group.add(endPost);
    // 상단 파이프
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, len, 8), postMat);
    pipe.position.set((x0 + x1) / 2, 2.84, (z0 + z1) / 2);
    pipe.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(x1 - x0, 0, z1 - z0).normalize(),
    );
    group.add(pipe);
    return { dirX, dirZ };
  };

  fenceRun(minX, minZ, maxX, minZ, 5);
  fenceRun(maxX, minZ, maxX, maxZ, 13);
  fenceRun(maxX, maxZ, minX, maxZ, 29);
  fenceRun(minX, maxZ, minX, minZ, 41);

  // 출입구 표지판 + 철제 프레임 아치
  const yardSign = signMesh('왕고철 폐차장', { w: 4.4, h: 1.0, bg: '#2b2620', fg: '#f2b705' });
  yardSign.position.set(0, 2.95, minZ + 0.06);
  group.add(yardSign);
  for (const s of [-1, 1]) {
    const arch = box(0.16, 3.4, 0.16, 0x3f474e, { x: s * 5.4, y: 1.7, z: minZ + 0.05, metal: 0.75, rough: 0.5 });
    group.add(arch);
    colliders.push(aabb(s * 5.4, minZ + 0.05, 0.4, 0.4));
  }
  group.add(box(10.9, 0.18, 0.18, 0x3f474e, { x: 0, y: 3.35, z: minZ + 0.05, metal: 0.75, rough: 0.5 }));
  // 아치에 매달린 낡은 체인
  for (const s of [-1, -0.5, 0.5, 1]) {
    for (let i = 0; i < 4; i += 1) {
      const link = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.008, 4, 8), postMat);
      link.position.set(s * 2.2, 3.2 - i * 0.07, minZ + 0.12);
      link.rotation.x = Math.PI / 2;
      link.rotation.y = (i % 2) * (Math.PI / 2);
      group.add(link);
    }
  }

  /* ---------- 오버헤드 갠트리 크레인 ---------- */
  const gantry = new THREE.Group();
  gantry.name = 'gantry-crane';
  const beamMat = std(0x8a6b3f, { rough: 0.62, metal: 0.55 });
  const gantryX = 5.9;
  const gantryZ = 8.4;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const leg = box(0.34, 5.9, 0.34, 0x8a6b3f, { x: sx * gantryX, y: 2.95, z: sz * gantryZ, metal: 0.55, rough: 0.62 });
      gantry.add(leg);
      // 대각 브레이스
      const brace = box(0.1, 2.1, 0.1, 0x7a5c34, {
        x: sx * (gantryX - 0.55), y: 1.2, z: sz * gantryZ, rz: sx * 0.55, metal: 0.5,
      });
      gantry.add(brace);
      // 바퀴/베이스
      gantry.add(box(0.9, 0.22, 0.7, 0x3f474e, { x: sx * gantryX, y: 0.11, z: sz * gantryZ, metal: 0.7, rough: 0.5 }));
      colliders.push(aabb(sx * gantryX, sz * gantryZ, 1.0, 0.8));
    }
    // 상부 사이드 빔 (z 방향)
    const sideBeam = box(0.28, 0.4, gantryZ * 2 + 0.6, 0x8a6b3f, { x: sx * gantryX, y: 5.95, metal: 0.55 });
    gantry.add(sideBeam);
  }
  // 브리지 빔 (x 방향) + 트롤리 + 훅
  const bridge = box(gantryX * 2 + 0.8, 0.42, 0.34, 0x9a7746, { x: 0, y: 6.1, z: -1.6, metal: 0.55 });
  gantry.add(bridge);
  const trolley = new THREE.Group();
  trolley.position.set(1.15, 6.28, -1.6);
  trolley.name = 'gantry-trolley';
  trolley.add(box(0.62, 0.34, 0.52, 0x596069, { y: 0.05, metal: 0.7, rough: 0.45 }));
  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 2.5, 6), std(0x2c2f33, { rough: 0.7, metal: 0.6 }));
  cable.position.y = -1.22;
  trolley.add(cable);
  const hookGroup = new THREE.Group();
  hookGroup.position.y = -2.45;
  const hook = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.045, 6, 14, Math.PI * 1.45), std(0x8a6b3f, { rough: 0.5, metal: 0.8 }));
  hook.rotation.x = Math.PI / 2;
  hook.rotation.z = 0.5;
  hookGroup.add(hook);
  hookGroup.add(box(0.09, 0.24, 0.09, 0x8a6b3f, { y: 0.16, metal: 0.8, rough: 0.5 }));
  trolley.add(hookGroup);
  gantry.add(trolley);
  // 크레인에 매달린 낡은 타이어 한 개
  const hangingTire = new THREE.Mesh(
    new THREE.TorusGeometry(0.36, 0.15, 8, 18),
    std(0x1c1c1e, { rough: 0.95 }),
  );
  hangingTire.position.set(0.4, 3.55, -1.6);
  hangingTire.rotation.y = 0.4;
  hangingTire.castShadow = true;
  gantry.add(hangingTire);
  group.add(gantry);
  updaters.push((dt, elapsed) => {
    hookGroup.rotation.z = Math.sin(elapsed * 0.9) * 0.05;
    hookGroup.rotation.x = Math.cos(elapsed * 0.7) * 0.035;
    hangingTire.rotation.z = Math.sin(elapsed * 0.8 + 1) * 0.06;
    trolley.position.x = 1.15 + Math.sin(elapsed * 0.18) * 0.25;
  });

  /* ---------- 작업등 스포트라이트 ---------- */
  const LAMP_POWER = 55;
  const lampSpots = [];
  const lampPoles = [];
  const buildLamp = (x, z, aimX, aimZ, seed) => {
    const pole = new THREE.Group();
    pole.name = 'work-lamp';
    pole.position.set(x, 0, z);
    pole.add(cyl(0.07, 0.1, 4.7, 0x565d63, { y: 2.35, metal: 0.7, rough: 0.45 }));
    // 받침
    pole.add(box(0.55, 0.16, 0.55, 0x3f474e, { y: 0.08, metal: 0.65 }));
    // 램프 헤드 (살짝 아래로 기울인 등갓)
    const head = new THREE.Group();
    head.position.set(0, 4.62, 0);
    head.rotation.set(0.6, Math.atan2(aimX - x, aimZ - z), 0);
    const shade = new THREE.Mesh(
      new THREE.ConeGeometry(0.42, 0.5, 14, 1, true),
      std(0x2c3238, { rough: 0.6, metal: 0.5, side: THREE.DoubleSide }),
    );
    shade.position.y = -0.2;
    head.add(shade);
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xfff2cf, emissive: 0xffe4a8, emissiveIntensity: 3 }),
    );
    bulb.position.y = -0.38;
    head.add(bulb);
    pole.add(head);
    group.add(pole);
    colliders.push(aabb(x, z, 0.6, 0.6));

    const spot = new THREE.SpotLight(0xffe2b0, LAMP_POWER, 30, 0.62, 0.55, 1.9);
    spot.position.set(x, 4.6, z);
    spot.target.position.set(aimX, 0, aimZ);
    spot.castShadow = false;
    scene.add(spot);
    scene.add(spot.target);
    lampSpots.push({ spot, bulb, seed });
    lampPoles.push(pole);
    return pole;
  };
  buildLamp(-10.6, 9.7, -2, 1, 3);
  buildLamp(8.2, -4.6, 2, -1, 7);
  buildLamp(0.6, 10.2, 0, 1.5, 11);

  /* ---------- 드럼통 모닥불 (깜박이는 포인트 라이트) ---------- */
  const FIRE_X = -1.6;
  const FIRE_Z = 6.5;
  const fire = new THREE.Group();
  fire.name = 'fire-barrel';
  fire.position.set(FIRE_X, 0, FIRE_Z);
  const barrelMat = std(0x6e3b2e, { rough: 0.75, metal: 0.45 });
  fire.add(cyl(0.34, 0.34, 0.95, 0x6e3b2e, { y: 0.475, seg: 16 }));
  for (const y of [0.2, 0.48, 0.76]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.345, 0.02, 5, 18), std(0x4a2a20, { metal: 0.6 }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = y;
    fire.add(ring);
  }
  // 숯/재
  const coals = new THREE.Mesh(new THREE.CircleGeometry(0.3, 16), new THREE.MeshBasicMaterial({ color: 0xff5a1a }));
  coals.rotation.x = -Math.PI / 2;
  coals.position.y = 0.93;
  fire.add(coals);
  // 불꽃 (가산 혼합 콘 3장)
  const flames = [];
  for (let i = 0; i < 3; i += 1) {
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.24 - i * 0.05, 0.62 - i * 0.12, 8, 1, true),
      new THREE.MeshBasicMaterial({
        color: i === 0 ? 0xff7a22 : i === 1 ? 0xffab3d : 0xffe08a,
        transparent: true, opacity: 0.7 - i * 0.16, depthWrite: false,
        blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      }),
    );
    flame.position.y = 1.18 + i * 0.1;
    flame.rotation.y = i * 1.1;
    fire.add(flame);
    flames.push(flame);
  }
  const fireLight = new THREE.PointLight(0xff7a30, 20, 14, 1.8);
  fireLight.position.set(0, 1.35, 0);
  fireLight.castShadow = false;
  fire.add(fireLight);
  group.add(fire);
  colliders.push(aabb(FIRE_X, FIRE_Z, 0.9, 0.9));

  // 불티 (위로 떠오르는 점)
  const EMBERS = 48;
  const emberPos = new Float32Array(EMBERS * 3);
  const emberSeed = seeded(303);
  const emberData = [];
  for (let i = 0; i < EMBERS; i += 1) {
    emberData.push({
      phase: emberSeed(),
      speed: 0.5 + emberSeed() * 0.9,
      radius: 0.05 + emberSeed() * 0.22,
      angle: emberSeed() * Math.PI * 2,
      wobble: 0.5 + emberSeed() * 1.5,
    });
    emberPos[i * 3] = FIRE_X;
    emberPos[i * 3 + 1] = 1.0;
    emberPos[i * 3 + 2] = FIRE_Z;
  }
  const emberGeo = new THREE.BufferGeometry();
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
  const embers = new THREE.Points(emberGeo, new THREE.PointsMaterial({
    color: 0xffa040, size: 0.035, transparent: true, opacity: 0.9,
    depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  embers.name = 'fire-embers';
  embers.frustumCulled = false;
  group.add(embers);

  updaters.push((dt, elapsed) => {
    const flicker = 0.72
      + Math.sin(elapsed * 11.3) * 0.12
      + Math.sin(elapsed * 23.7 + 1.3) * 0.07
      + Math.sin(elapsed * 5.1) * 0.08;
    fireLight.intensity = 20 * Math.max(0.45, flicker);
    flames.forEach((flame, i) => {
      const s = 0.85 + Math.sin(elapsed * (9 + i * 2.3) + i) * 0.18 + Math.random() * 0.06;
      flame.scale.set(1 + Math.sin(elapsed * 6 + i) * 0.08, s, 1);
      flame.rotation.y += dt * (0.8 + i * 0.5);
    });
    coals.material.color.setHSL(0.035 + Math.random() * 0.02, 1, 0.5 + Math.random() * 0.08);
    for (let i = 0; i < EMBERS; i += 1) {
      const d = emberData[i];
      const cycle = (elapsed * d.speed + d.phase) % 1;
      const y = 1.0 + cycle * 2.2;
      const r = d.radius * (0.4 + cycle);
      emberPos[i * 3] = FIRE_X + Math.cos(d.angle + elapsed * d.wobble) * r;
      emberPos[i * 3 + 1] = y;
      emberPos[i * 3 + 2] = FIRE_Z + Math.sin(d.angle + elapsed * d.wobble) * r;
    }
    emberGeo.attributes.position.needsUpdate = true;
    // 작업등 미세한 플리커 (한 등만 살짝)
    lampSpots.forEach(({ spot, bulb, seed }, i) => {
      const f = 0.94 + Math.sin(elapsed * (2.1 + i * 0.7) + seed) * 0.03
        + (Math.sin(elapsed * 31 + seed * 3) > 0.985 ? -0.12 : 0);
      spot.intensity = LAMP_POWER * f;
      bulb.material.emissiveIntensity = 2.6 * f;
    });
  });

  /* ---------- 차 거치대 여러 대 — 무한한 자동차가 계속 입고되는 폐차장 ---------- */
  const carSlots = [
    { x: 0, z: 0.5, rotY: 0 },
    { x: -7.5, z: 4.6, rotY: 0.35 },
    { x: 7.5, z: 4.6, rotY: -0.35 },
    { x: -4.2, z: -6.4, rotY: 0.18 },
    { x: 4.2, z: -6.4, rotY: -0.18 },
  ];
  for (const [slotIndex, slot] of carSlots.entries()) {
    const stand = new THREE.Group();
    stand.name = slotIndex === 0 ? 'car-stand' : `car-stand-${slotIndex}`;
    stand.position.set(slot.x, 0, slot.z);
    stand.rotation.y = slot.rotY;
    for (const s of [-1, 1]) {
      stand.add(box(4.6, 0.12, 0.22, 0x3c4147, { z: s * 0.72, y: 0.06, metal: 0.7, rough: 0.45 }));
      for (const bx of [-1.5, 1.5]) {
        stand.add(box(0.5, 0.34, 0.5, 0x8a7a5c, { x: bx, z: s * 0.72, y: 0.17 }));
      }
      // 거치대 위 노란 안전 스트라이프
      for (let i = 0; i < 5; i += 1) {
        stand.add(box(0.5, 0.015, 0.16, 0xd8a92a, { x: -1.6 + i * 0.8, y: 0.075, z: s * 0.72, rough: 0.8 }));
      }
    }
    group.add(stand);
    colliders.push(aabb(slot.x, slot.z, 4.4, 2.3)); // 차 본체 (부품 작업은 팔 닿는 거리에서)
  }

  /* ---------- 저울/판매대 (동쪽) ---------- */
  const sellPos = new THREE.Vector3(10.5, 0, -4);
  const scale = new THREE.Group();
  scale.name = 'scale-station';
  scale.position.copy(sellPos);
  scale.rotation.y = -Math.PI / 2;
  const hazardTex = hazardTexture();
  hazardTex.wrapS = hazardTex.wrapT = THREE.RepeatWrapping;
  hazardTex.repeat.set(3, 3);
  const hazardMat = new THREE.MeshStandardMaterial({ map: hazardTex, roughness: 0.8, metalness: 0.2 });

  // 계단식 램프 + 바닥 플랫폼
  scale.add(box(3.0, 0.12, 3.0, 0x4e555c, { y: 0.06, metal: 0.6, rough: 0.5 }));
  scale.add(box(2.55, 0.2, 2.55, 0x565d63, { y: 0.2, metal: 0.7, rough: 0.4 }));
  // 위험 표시 테두리
  const border = new THREE.Mesh(new THREE.PlaneGeometry(2.55, 2.55), hazardMat);
  border.rotation.x = -Math.PI / 2;
  border.position.set(0, 0.305, 0);
  scale.add(border);
  scale.add(box(2.3, 0.06, 2.3, 0x2f3438, { y: 0.32, metal: 0.75, rough: 0.35 }));
  // 계량 접시
  scale.add(box(1.9, 0.04, 1.9, 0x9aa1a8, { y: 0.36, metal: 0.85, rough: 0.25 }));
  // 램프 경사판
  scale.add(box(2.2, 0.1, 0.9, 0x4e555c, { y: 0.16, z: 1.75, rx: -0.22, metal: 0.55 }));
  // 기둥 + 표시창
  scale.add(cyl(0.06, 0.06, 2.2, 0x4c565e, { x: 1.05, y: 1.1, z: -1.05, metal: 0.7 }));
  const displayCanvas = document.createElement('canvas');
  displayCanvas.width = 512;
  displayCanvas.height = 192;
  const displayCtx = displayCanvas.getContext('2d');
  const displayTex = new THREE.CanvasTexture(displayCanvas);
  displayTex.colorSpace = THREE.SRGBColorSpace;
  function drawDisplay(text = '0.0 kg', sub = '고철 계량') {
    displayCtx.fillStyle = '#0b1410';
    displayCtx.fillRect(0, 0, 512, 192);
    displayCtx.strokeStyle = '#1e2a22';
    displayCtx.lineWidth = 8;
    displayCtx.strokeRect(8, 8, 496, 176);
    displayCtx.fillStyle = '#7dffa8';
    displayCtx.font = '900 92px "Courier New", monospace';
    displayCtx.textAlign = 'right';
    displayCtx.textBaseline = 'middle';
    displayCtx.fillText(text, 470, 92);
    displayCtx.fillStyle = '#4ea86e';
    displayCtx.font = '700 34px system-ui, sans-serif';
    displayCtx.textAlign = 'left';
    displayCtx.fillText(sub, 30, 160);
    displayTex.needsUpdate = true;
  }
  drawDisplay();
  const displayMat = new THREE.MeshStandardMaterial({
    map: displayTex, emissiveMap: displayTex, emissive: 0xffffff, emissiveIntensity: 0.75,
    roughness: 0.4, metalness: 0.1,
  });
  const display = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.44), displayMat);
  display.position.set(1.05, 2.28, -0.98);
  scale.add(display);
  scale.add(box(1.3, 0.56, 0.16, 0x1d1a16, { x: 1.05, y: 2.28, z: -1.07, rough: 0.7 }));
  const sellSign = signMesh('저울 · 판매', { w: 2.4 });
  sellSign.position.set(0, 3.25, -1.08);
  scale.add(sellSign);
  // 안전 난간
  for (const sx of [-1, 1]) {
    scale.add(cyl(0.035, 0.035, 1.0, 0xd8a92a, { x: sx * 1.28, y: 0.5, z: 1.05, metal: 0.5 }));
    scale.add(cyl(0.03, 0.03, 1.0, 0xd8a92a, { x: sx * 1.28, y: 0.5, z: -1.05, metal: 0.5 }));
    scale.add(box(0.05, 0.05, 2.1, 0xd8a92a, { x: sx * 1.28, y: 0.98, metal: 0.5 }));
  }
  group.add(scale);
  colliders.push(aabb(sellPos.x, sellPos.z, 2.9, 2.9));

  /* ---------- 수레 반납존 (저울 옆) ---------- */
  const cartZone = new THREE.Group();
  cartZone.name = 'cart-return';
  cartZone.position.set(7.4, 0, 0.6);
  const zoneTex = hazardTexture();
  zoneTex.wrapS = zoneTex.wrapT = THREE.RepeatWrapping;
  zoneTex.repeat.set(2, 2);
  const zoneMat = new THREE.MeshStandardMaterial({
    map: zoneTex, transparent: true, opacity: 0.75, roughness: 0.85, metalness: 0.1,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  });
  const zone = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.2), zoneMat);
  zone.rotation.x = -Math.PI / 2;
  zone.position.y = 0.018;
  cartZone.add(zone);
  // 반납 표지
  const cartSignPole = cyl(0.04, 0.04, 1.7, 0x565d63, { x: 1.0, y: 0.85, z: -0.85, metal: 0.7 });
  cartZone.add(cartSignPole);
  const cartSign = signMesh('수레 반납', { w: 1.25, h: 0.42, bg: '#2f6b46', fg: '#eaf7ee' });
  cartSign.position.set(1.0, 1.82, -0.84);
  cartZone.add(cartSign);
  // 손수레 2대
  const cartFrame = std(0x9c4a2a, { rough: 0.6, metal: 0.5 });
  const cartWheel = std(0x15161a, { rough: 0.95 });
  for (const [cx, cz, ry] of [[-0.45, 0.1, 0.35], [0.55, -0.25, -0.4]]) {
    const cart = new THREE.Group();
    cart.position.set(cx, 0, cz);
    cart.rotation.y = ry;
    cart.add(box(0.62, 0.42, 0.9, 0x8a7a5c, { y: 0.5, rough: 0.85 }));
    cart.add(box(0.66, 0.05, 0.94, 0x6b5d44, { y: 0.72, rough: 0.9 }));
    for (const s of [-1, 1]) {
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.06, 6, 14), cartWheel);
      wheel.position.set(s * 0.3, 0.17, -0.32);
      wheel.rotation.y = Math.PI / 2;
      cart.add(wheel);
      cart.add(box(0.05, 0.6, 0.05, cartFrame, { x: s * 0.3, y: 0.55, z: 0.45, metal: 0.6 }));
    }
    cart.add(box(0.6, 0.05, 0.05, cartFrame, { y: 0.9, z: 0.45, metal: 0.6 }));
    cartZone.add(cart);
  }
  group.add(cartZone);
  colliders.push(aabb(6.95, 0.7, 0.85, 1.05));
  colliders.push(aabb(7.95, 0.35, 0.85, 1.05));

  /* ---------- 창고 (서쪽 컨테이너) ---------- */
  const warehousePos = new THREE.Vector3(-11.5, 0, -4);
  const warehouse = new THREE.Group();
  warehouse.name = 'warehouse';
  warehouse.position.copy(warehousePos);
  warehouse.rotation.y = Math.PI / 2;
  const container = box(6.0, 2.6, 2.6, 0x31556e, { y: 1.3, metal: 0.45, rough: 0.6 });
  warehouse.add(container);
  for (let i = 0; i < 11; i += 1) {
    warehouse.add(box(0.12, 2.5, 0.08, 0x27455c, { x: -2.75 + i * 0.55, y: 1.3, z: 1.33, metal: 0.45 }));
  }
  // 지붕 골판지
  warehouse.add(box(6.2, 0.08, 2.7, 0x3d6076, { y: 2.64, metal: 0.5, rough: 0.6 }));
  // 열린 문 + 안쪽 어둠
  warehouse.add(box(1.7, 2.1, 0.1, 0x10151a, { x: 1.6, y: 1.05, z: 1.34 }));
  warehouse.add(box(0.06, 2.1, 0.06, 0x27455c, { x: 2.45, y: 1.05, z: 1.3, metal: 0.5 }));
  // 문 옆 작은 작업등
  const doorLamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.06, 8, 6),
    new THREE.MeshStandardMaterial({ color: 0xffdca8, emissive: 0xffc879, emissiveIntensity: 2.2 }),
  );
  doorLamp.position.set(0.65, 2.2, 1.38);
  warehouse.add(doorLamp);
  const whSign = signMesh('창고', { w: 1.8 });
  whSign.position.set(-0.8, 3.05, 1.0);
  warehouse.add(whSign);
  group.add(warehouse);
  colliders.push(aabb(warehousePos.x, warehousePos.z, 2.8, 6.2));

  /* ---------- 왕고철 NPC (판매대 옆 의자) ---------- */
  const npcPos = new THREE.Vector3(10.5, 0, 1.6);
  const npc = new THREE.Group();
  npc.name = 'wang-gochul';
  npc.position.copy(npcPos);
  npc.rotation.y = -Math.PI / 2.4;
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.26, 0.34, 0.95, 12),
    new THREE.MeshStandardMaterial({ color: 0x4a5d3a, roughness: 0.95 }),
  );
  body.position.y = 0.95;
  body.castShadow = true;
  npc.add(body);
  // 작업 조끼
  const vest = new THREE.Mesh(
    new THREE.CylinderGeometry(0.29, 0.31, 0.5, 10, 1, true),
    new THREE.MeshStandardMaterial({ color: 0xd88a2a, roughness: 0.9, side: THREE.DoubleSide }),
  );
  vest.position.y = 1.02;
  npc.add(vest);
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.21, 18, 14),
    new THREE.MeshStandardMaterial({ color: 0xd9a37e, roughness: 0.75 }),
  );
  head.position.y = 1.66;
  head.castShadow = true;
  npc.add(head);
  const hat = new THREE.Mesh(
    new THREE.CylinderGeometry(0.23, 0.25, 0.14, 14),
    new THREE.MeshStandardMaterial({ color: 0x8a3324, roughness: 0.9 }),
  );
  hat.position.y = 1.86;
  npc.add(hat);
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.03, 16), hat.material);
  brim.position.y = 1.79;
  npc.add(brim);
  for (const s of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.06, 0.62, 8), body.material);
    arm.position.set(s * 0.34, 1.05, 0.05);
    arm.rotation.z = s * 0.35;
    npc.add(arm);
    const leg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.08, 0.55, 8),
      new THREE.MeshStandardMaterial({ color: 0x333a44, roughness: 0.95 }),
    );
    leg.position.set(s * 0.15, 0.28, 0);
    npc.add(leg);
  }
  // 접이식 의자
  npc.add(box(0.5, 0.05, 0.5, 0x6b4a33, { y: 0.46, z: -0.2 }));
  for (const [sx, sz] of [[-0.2, -0.4], [0.2, -0.4], [-0.2, 0.05], [0.2, 0.05]]) {
    npc.add(box(0.04, 0.46, 0.04, 0x3f474e, { x: sx, y: 0.23, z: sz, metal: 0.6 }));
  }
  const npcSign = signMesh('왕고철', { w: 1.15, h: 0.36, bg: '#2b2620', fg: '#f2b705' });
  npcSign.position.set(0, 2.35, 0);
  npc.add(npcSign);
  group.add(npc);
  colliders.push(aabb(npcPos.x, npcPos.z, 0.8, 0.8));

  /* ---------- 작업대·공구함·공구벽 ---------- */
  const bench = new THREE.Group();
  bench.name = 'workbench';
  bench.position.set(0, 0, 8.6);
  bench.rotation.y = Math.PI - 0.35;
  bench.add(box(2.4, 0.1, 0.9, 0x7a6248, { y: 0.94, rough: 0.9 }));
  // 상판 앞 모서리 철제 보강
  bench.add(box(2.42, 0.06, 0.08, 0x4c565e, { y: 0.9, z: 0.45, metal: 0.7 }));
  for (const [lx, lz] of [[-1.1, -0.35], [1.1, -0.35], [-1.1, 0.35], [1.1, 0.35]]) {
    bench.add(box(0.09, 0.94, 0.09, 0x4c565e, { x: lx, z: lz, y: 0.47, metal: 0.6 }));
    bench.add(box(0.2, 0.05, 0.2, 0x2f3438, { x: lx, z: lz, y: 0.03, metal: 0.5 }));
  }
  // 서랍장
  bench.add(box(0.7, 0.55, 0.55, 0x5e4a35, { x: 0.75, y: 0.3, z: 0.0, rough: 0.85 }));
  for (let i = 0; i < 3; i += 1) {
    bench.add(box(0.62, 0.04, 0.02, 0x8f9aa3, { x: 0.75, y: 0.16 + i * 0.16, z: 0.28, metal: 0.8, rough: 0.3 }));
    bench.add(box(0.14, 0.025, 0.03, 0x2c2f33, { x: 0.75, y: 0.16 + i * 0.16, z: 0.3, metal: 0.6 }));
  }
  // 공구함 (빨간)
  bench.add(box(0.66, 0.3, 0.36, 0xb03a2e, { x: -0.55, y: 1.11, rough: 0.5, metal: 0.4 }));
  bench.add(box(0.68, 0.05, 0.38, 0x8f2b21, { x: -0.55, y: 1.28, rough: 0.5, metal: 0.4 }));
  bench.add(box(0.2, 0.03, 0.03, 0x2c2f33, { x: -0.55, y: 1.3, z: 0.18, metal: 0.7 }));
  // 바이스
  bench.add(box(0.24, 0.16, 0.2, 0x4c565e, { x: 1.15, y: 1.06, z: 0.1, metal: 0.7 }));
  bench.add(box(0.1, 0.12, 0.1, 0x6d747c, { x: 1.15, y: 1.18, z: 0.1, metal: 0.8 }));
  // 공구벽 (펙보드 + 걸린 공구 실루엣)
  const pegTex = canvasTexture((ctx, w, h) => {
    ctx.fillStyle = '#4a3d2e';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(28,24,18,0.55)';
    for (let y = 10; y < h; y += 18) {
      for (let x = 10; x < w; x += 18) {
        ctx.beginPath();
        ctx.arc(x, y, 2, 0, 7);
        ctx.fill();
      }
    }
  }, 256, 128);
  const peg = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 1.2), new THREE.MeshStandardMaterial({ map: pegTex, roughness: 0.95 }));
  peg.position.set(0, 1.75, -0.52);
  bench.add(peg);
  // 공구 실루엣 (렌치/망치/톱)
  const toolSil = std(0x8f9aa3, { rough: 0.4, metal: 0.8 });
  bench.add(box(0.05, 0.5, 0.03, 0x8f9aa3, { x: -0.7, y: 1.7, z: -0.48, rz: 0.1, metal: 0.8, rough: 0.4 }));
  bench.add(box(0.12, 0.1, 0.03, 0x8f9aa3, { x: -0.73, y: 1.97, z: -0.48, metal: 0.8, rough: 0.4 }));
  bench.add(box(0.05, 0.42, 0.03, 0x8f9aa3, { x: 0.05, y: 1.68, z: -0.48, metal: 0.8, rough: 0.4 }));
  bench.add(box(0.2, 0.09, 0.05, 0x6d747c, { x: 0.05, y: 1.92, z: -0.48, metal: 0.7 }));
  bench.add(box(0.62, 0.06, 0.03, 0x8f9aa3, { x: 0.72, y: 1.62, z: -0.48, rz: -0.25, metal: 0.8, rough: 0.4 }));
  // 작업대 위 부품 잡동사니
  bench.add(box(0.3, 0.12, 0.22, 0x6b4a33, { x: -1.05, y: 1.06, z: 0.1 }));
  bench.add(box(0.2, 0.08, 0.14, 0x8a8f96, { x: 0.1, y: 1.03, z: -0.1, metal: 0.7, rough: 0.4 }));
  bench.add(cyl(0.04, 0.04, 0.18, 0xc9a86a, { x: -0.2, y: 1.02, z: 0.15, rx: 1.2, rough: 0.9 }));
  group.add(bench);
  colliders.push(aabb(0, 8.6, 2.6, 1.2));

  // 공구 그림자용 작업등 하나 더 (작업대 위 작은 램프)
  const benchLamp = new THREE.PointLight(0xffd7a0, 6, 7, 1.8);
  benchLamp.position.set(0, 2.4, 8.4);
  scene.add(benchLamp);

  /* ---------- 고철 더미들 ---------- */
  const rnd = seeded(777);
  const pileSpots = [
    [-13.5, 7.5, 2.4], [13.5, 7.5, 2.4], [-14.5, -1, 2.0], [14.5, -8.5, 2.2], [-10.5, -9, 2.4], [10.5, -9.2, 2.2],
  ];
  const scrapColors = [0x6b4a33, 0x7a7f85, 0x8a5a3b, 0x555b61, 0x9c6b46, 0x4e5a52];
  for (const [px, pz, pr] of pileSpots) {
    const pile = new THREE.Group();
    pile.name = 'scrap-pile';
    pile.position.set(px, 0, pz);
    const mound = new THREE.Mesh(
      new THREE.ConeGeometry(pr, pr * 0.62, 9),
      new THREE.MeshStandardMaterial({ color: 0x5e4c38, roughness: 1, flatShading: true }),
    );
    mound.position.y = pr * 0.31;
    mound.castShadow = mound.receiveShadow = true;
    pile.add(mound);
    for (let i = 0; i < 22; i += 1) {
      const a = rnd() * Math.PI * 2;
      const r = rnd() * pr * 0.85;
      const chunk = box(
        0.25 + rnd() * 0.7, 0.1 + rnd() * 0.28, 0.2 + rnd() * 0.5,
        scrapColors[Math.floor(rnd() * scrapColors.length)],
        { x: Math.cos(a) * r, z: Math.sin(a) * r, y: Math.max(0.08, (1 - r / pr) * pr * 0.55), metal: 0.55, rough: 0.65 },
      );
      chunk.rotation.set(rnd() * 0.8, rnd() * Math.PI, rnd() * 0.8);
      pile.add(chunk);
    }
    // 삐져나온 철근/파이프
    for (let i = 0; i < 4; i += 1) {
      const pipe = cyl(0.02, 0.02, 0.9 + rnd() * 1.1, 0x7a7f85, {
        x: (rnd() - 0.5) * pr, z: (rnd() - 0.5) * pr, y: pr * 0.35 + rnd() * 0.4,
        rx: (rnd() - 0.5) * 1.4, rz: (rnd() - 0.5) * 1.4, metal: 0.7, rough: 0.5,
      });
      pile.add(pipe);
    }
    group.add(pile);
    colliders.push(aabb(px, pz, pr * 1.55, pr * 1.55));
  }

  /* ---------- 타이어 더미 ---------- */
  const tireMat = std(0x1c1c1e, { rough: 0.95, metal: 0.05 });
  const tireSpots = [[-2.4, -9.8, 4], [13.9, 3.1, 3], [-15.0, -4.6, 2]];
  for (const [tx, tz, count] of tireSpots) {
    for (let i = 0; i < count; i += 1) {
      const tire = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.14, 8, 20), tireMat);
      tire.rotation.x = Math.PI / 2;
      tire.rotation.z = (rnd() - 0.5) * 0.2;
      tire.position.set(tx + (rnd() - 0.5) * 0.14, 0.15 + i * 0.275, tz + (rnd() - 0.5) * 0.14);
      tire.castShadow = true;
      tire.receiveShadow = true;
      group.add(tire);
    }
    // 옆으로 기대 세운 타이어
    const lean = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.15, 8, 20), tireMat);
    lean.position.set(tx + 0.75, 0.38, tz + 0.2);
    lean.rotation.set(0.35, 0.4, 0);
    lean.castShadow = true;
    group.add(lean);
    colliders.push(aabb(tx, tz, 1.1, 1.1));
  }

  /* ---------- 폐차 적재 실루엣 ---------- */
  function wreckCar(x, z, ry, scaleFactor, y = 0) {
    const wreck = new THREE.Group();
    wreck.position.set(x, y, z);
    wreck.rotation.y = ry;
    wreck.scale.setScalar(scaleFactor);
    const rust = 0x7a4a2c;
    const darkRust = 0x5c3a24;
    wreck.add(box(3.1, 0.55, 1.5, rust, { y: 0.62, rough: 0.95, metal: 0.35 }));
    wreck.add(box(1.7, 0.5, 1.35, darkRust, { x: -0.2, y: 1.12, rough: 0.95, metal: 0.3 }));
    // 창문 구멍
    wreck.add(box(1.68, 0.34, 1.42, 0x0d0d0f, { x: -0.2, y: 1.16, rough: 1 }));
    // 찌그러진 보닛
    wreck.add(box(1.2, 0.16, 1.42, rust, { x: 1.35, y: 0.95, rz: 0.12, rough: 0.95 }));
    for (const [wx, wz] of [[-1.0, -0.72], [1.0, -0.72], [-1.0, 0.72], [1.0, 0.72]]) {
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.11, 6, 14), tireMat);
      wheel.position.set(wx, 0.3, wz);
      wheel.rotation.y = Math.PI / 2;
      wheel.rotation.x = 0.2;
      wreck.add(wheel);
    }
    return wreck;
  }
  const wrecks = [
    [-14.8, 10.6, 0.5, 1.15, 0],
    [-14.6, 10.5, 0.35, 0.95, 1.05],
    [15.0, 10.6, -0.6, 1.0, 0],
    [15.2, -3.4, 2.6, 0.9, 0],
  ];
  for (const [wx, wz, ry, sc, y] of wrecks) {
    group.add(wreckCar(wx, wz, ry, sc, y));
  }
  colliders.push(aabb(-14.7, 10.5, 3.2, 2.2));
  colliders.push(aabb(15.0, 10.6, 3.0, 2.0));
  colliders.push(aabb(15.2, -3.4, 3.0, 2.0));

  /* ---------- 드럼통 · 팔레트 · 케이블 스풀 ---------- */
  const drums = [
    [-14.5, -8.1, 0x74563a], [-13.7, -8.5, 0x3f5a68], [-14.9, -8.9, 0x6e3b2e],
    [14.6, 0.5, 0x6e3b2e], [6.4, 6.9, 0x3f5a68],
  ];
  for (const [bx, bz, c] of drums) {
    const barrel = cyl(0.32, 0.32, 0.92, c, { x: bx, y: 0.46, z: bz, seg: 14, rough: 0.7, metal: 0.4 });
    group.add(barrel);
    for (const y of [0.25, 0.68]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.325, 0.018, 4, 14), std(0x3a3f45, { metal: 0.7 }));
      ring.rotation.x = Math.PI / 2;
      ring.position.set(bx, y, bz);
      group.add(ring);
    }
    colliders.push(aabb(bx, bz, 0.75, 0.75));
  }
  // 팔레트
  for (const [px, pz, ry] of [[3.6, 9.0, 0.3], [-12.6, 3.0, -0.2]]) {
    const pallet = new THREE.Group();
    pallet.position.set(px, 0, pz);
    pallet.rotation.y = ry;
    for (let i = 0; i < 5; i += 1) {
      pallet.add(box(1.2, 0.04, 0.16, 0x9a8262, { y: 0.14, z: -0.42 + i * 0.21, rough: 0.95 }));
    }
    for (const s of [-1, 0, 1]) {
      pallet.add(box(1.2, 0.08, 0.1, 0x7a6648, { y: 0.06, z: s * 0.42, rough: 0.95 }));
    }
    group.add(pallet);
    colliders.push(aabb(px, pz, 1.4, 1.1));
  }
  // 케이블 스풀
  for (const [sx, sz] of [[-2.6, 7.6], [11.2, -6.4]]) {
    const spool = new THREE.Group();
    spool.position.set(sx, 0, sz);
    for (const s of [-1, 1]) {
      const flange = cyl(0.55, 0.55, 0.08, 0x7a6248, { x: s * 0.3, y: 0.55, rz: Math.PI / 2, rough: 0.9 });
      spool.add(flange);
    }
    spool.add(cyl(0.35, 0.35, 0.6, 0x2c2f33, { y: 0.55, rz: Math.PI / 2, rough: 0.85 }));
    spool.rotation.y = 0.4;
    group.add(spool);
    colliders.push(aabb(sx, sz, 1.3, 1.2));
  }

  /* ---------- 먼 지평선 실루엣 (창고/시가지) ---------- */
  const hillMat = new THREE.MeshBasicMaterial({ color: 0x4a4152, fog: true });
  const horizon = new THREE.Group();
  horizon.name = 'horizon';
  for (let i = 0; i < 14; i += 1) {
    const a = (i / 14) * Math.PI * 2 + 0.3;
    const r = 78 + (i % 3) * 8;
    const h = 6 + ((i * 3.7) % 9);
    const hilly = new THREE.Mesh(new THREE.ConeGeometry(14 + (i % 4) * 5, h, 5), hillMat);
    hilly.position.set(Math.cos(a) * r, h / 2 - 1, Math.sin(a) * r);
    hilly.rotation.y = a;
    horizon.add(hilly);
  }
  // 멀리 보이는 건물/굴뚝
  for (const [bx, bz, bw, bh] of [[-38, -44, 8, 16], [-28, -50, 5, 11], [42, -40, 7, 13]]) {
    const bld = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bw), hillMat);
    bld.position.set(bx, bh / 2 - 1, bz);
    horizon.add(bld);
  }
  group.add(horizon);

  /* ---------- 저울 표시창 텍스트 ---------- */
  function setScaleText(text, sub) {
    drawDisplay(text, sub);
    return text;
  }

  /* ---------- 애니메이션 틱 ---------- */
  function update(dt, elapsed) {
    for (const fn of updaters) fn(dt, elapsed);
  }

  return {
    group,
    colliders,
    bounds: YARD_BOUNDS,
    carStand: new THREE.Vector3(0, 0.34, 0.5),
    carSlots: carSlots.map((slot) => ({
      pos: new THREE.Vector3(slot.x, 0.34, slot.z),
      rotY: slot.rotY,
    })),
    stations: {
      sell: { pos: sellPos, radius: 3.4, label: '저울 · 판매' },
      warehouse: { pos: new THREE.Vector3(warehousePos.x + 1.6, 0, warehousePos.z + 1.6), radius: 3.4, label: '창고' },
      npc: { pos: npcPos, radius: 3.0, label: '왕고철 영감님' },
    },
    npcGroup: npc,
    lights: { sun, hemi, ambient, fire: fireLight, lamps: lampSpots.map((l) => l.spot) },
    props: { gantry, fire, scale, cartZone, bench, warehouse },
    setScaleText,
    update,
  };
}
