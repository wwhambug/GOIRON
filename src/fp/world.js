/**
 * 폐차장 맵 — 바닥, 울타리, 고철 더미, 저울/판매대, 창고, 왕고철 NPC 자리,
 * 차 거치대. 콜라이더(AABB)와 상호작용 지점(stations)을 함께 반환한다.
 * 좌표: 차는 원점, +X 동쪽(판매대), -X 서쪽(창고), 단위 미터.
 */

import * as THREE from 'three';

export const YARD_BOUNDS = { minX: -17, maxX: 17, minZ: -12, maxZ: 12 };

function canvasTexture(draw, w = 256, h = 256) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function signMesh(text, { w = 2.2, h = 0.62, bg = '#f2b705', fg = '#241d05' } = {}) {
  const tex = canvasTexture((ctx, cw, ch) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cw, ch);
    ctx.strokeStyle = fg;
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, cw - 10, ch - 10);
    ctx.fillStyle = fg;
    ctx.font = `900 ${Math.floor(ch * 0.52)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cw / 2, ch / 2 + 2);
  }, 512, 144);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }),
  );
  return mesh;
}

function box(w, h, d, color, { x = 0, y = null, z = 0, rough = 0.9, metal = 0.15 } = {}) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }),
  );
  mesh.position.set(x, y ?? h / 2, z);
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

export function buildYard(scene) {
  const colliders = [];
  const group = new THREE.Group();
  scene.add(group);

  /* 하늘/조명 */
  scene.background = new THREE.Color(0x9db8c9);
  scene.fog = new THREE.Fog(0x9db8c9, 38, 95);
  const hemi = new THREE.HemisphereLight(0xdfeaf2, 0x5c4a33, 0.95);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2d8, 2.1);
  sun.position.set(18, 26, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -24;
  sun.shadow.camera.right = 24;
  sun.shadow.camera.top = 20;
  sun.shadow.camera.bottom = -20;
  sun.shadow.camera.far = 70;
  scene.add(sun);

  /* 바닥: 자갈+기름때 텍스처 */
  const groundTex = canvasTexture((ctx, w, h) => {
    ctx.fillStyle = '#6e6252';
    ctx.fillRect(0, 0, w, h);
    const rnd = seeded(42);
    for (let i = 0; i < 2600; i += 1) {
      const g = 84 + Math.floor(rnd() * 70);
      ctx.fillStyle = `rgb(${g + 14},${g},${g - 18})`;
      ctx.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 3, 2 + rnd() * 3);
    }
    for (let i = 0; i < 26; i += 1) {
      ctx.fillStyle = 'rgba(28,24,18,0.35)';
      ctx.beginPath();
      ctx.ellipse(rnd() * w, rnd() * h, 8 + rnd() * 30, 5 + rnd() * 16, rnd() * 3, 0, 7);
      ctx.fill();
    }
  }, 512, 512);
  groundTex.wrapS = groundTex.wrapT = THREE.RepeatWrapping;
  groundTex.repeat.set(9, 7);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(YARD_BOUNDS.maxX * 2 + 30, YARD_BOUNDS.maxZ * 2 + 30),
    new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);

  /* 울타리: 기둥 + 가로대 + 철망 느낌 패널 */
  const fenceMat = new THREE.MeshStandardMaterial({
    color: 0x7d8891, roughness: 0.6, metalness: 0.6, transparent: true, opacity: 0.42,
    side: THREE.DoubleSide,
  });
  const postMat = new THREE.MeshStandardMaterial({ color: 0x4c565e, roughness: 0.55, metalness: 0.7 });
  const { minX, maxX, minZ, maxZ } = YARD_BOUNDS;
  const fenceRun = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(len, 2.1), fenceMat);
    panel.position.set((x0 + x1) / 2, 1.15, (z0 + z1) / 2);
    panel.rotation.y = Math.atan2(x1 - x0, z1 - z0) + Math.PI / 2;
    group.add(panel);
    const posts = Math.floor(len / 2.8);
    for (let i = 0; i <= posts; i += 1) {
      const t = posts === 0 ? 0 : i / posts;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.4, 8), postMat);
      post.position.set(x0 + (x1 - x0) * t, 1.2, z0 + (z1 - z0) * t);
      post.castShadow = true;
      group.add(post);
    }
  };
  fenceRun(minX, minZ, maxX, minZ);
  fenceRun(maxX, minZ, maxX, maxZ);
  fenceRun(maxX, maxZ, minX, maxZ);
  fenceRun(minX, maxZ, minX, minZ);
  const yardSign = signMesh('왕고철 폐차장', { w: 4.4, h: 1.0, bg: '#2b2620', fg: '#f2b705' });
  yardSign.position.set(0, 2.9, minZ);
  group.add(yardSign);

  /* 차 거치대 여러 대 — 무한한 자동차가 계속 입고되는 폐차장 */
  const carSlots = [
    { x: 0, z: 0.5, rotY: 0 },
    { x: -7.5, z: 4.6, rotY: 0.35 },
    { x: 7.5, z: 4.6, rotY: -0.35 },
    { x: -4.2, z: -6.4, rotY: 0.18 },
    { x: 4.2, z: -6.4, rotY: -0.18 },
  ];
  for (const slot of carSlots) {
    const stand = new THREE.Group();
    stand.position.set(slot.x, 0, slot.z);
    stand.rotation.y = slot.rotY;
    for (const s of [-1, 1]) {
      stand.add(box(4.6, 0.12, 0.22, 0x3c4147, { z: s * 0.72, y: 0.06, metal: 0.7, rough: 0.45 }));
      for (const bx of [-1.5, 1.5]) {
        stand.add(box(0.5, 0.34, 0.5, 0x8a7a5c, { x: bx, z: s * 0.72, y: 0.17 }));
      }
    }
    group.add(stand);
    colliders.push(aabb(slot.x, slot.z, 4.4, 2.3)); // 차 본체 (부품 작업은 팔 닿는 거리에서)
  }

  /* 저울/판매대 (동쪽) */
  const sellPos = new THREE.Vector3(10.5, 0, -4);
  const scale = new THREE.Group();
  scale.position.copy(sellPos);
  const platform = box(2.4, 0.18, 2.4, 0x565d63, { y: 0.09, metal: 0.75, rough: 0.4 });
  scale.add(platform);
  scale.add(box(2.0, 0.06, 2.0, 0xf2b705, { y: 0.21, metal: 0.3, rough: 0.5 }));
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.2, 10), postMat);
  pole.position.set(1.0, 1.1, -1.0);
  pole.castShadow = true;
  scale.add(pole);
  const display = box(1.1, 0.62, 0.14, 0x1d1a16, { x: 1.0, y: 2.25, z: -1.0 });
  scale.add(display);
  const sellSign = signMesh('저울 · 판매', { w: 2.4 });
  sellSign.position.set(0, 3.1, -1.05);
  scale.add(sellSign);
  group.add(scale);
  colliders.push(aabb(sellPos.x, sellPos.z, 2.5, 2.5));

  /* 창고 (서쪽 컨테이너) */
  const warehousePos = new THREE.Vector3(-11.5, 0, -4);
  const warehouse = new THREE.Group();
  warehouse.position.copy(warehousePos);
  const container = box(6.0, 2.6, 2.6, 0x31556e, { y: 1.3, metal: 0.45, rough: 0.6 });
  warehouse.add(container);
  for (let i = 0; i < 9; i += 1) {
    warehouse.add(box(0.14, 2.5, 0.08, 0x27455c, { x: -2.7 + i * 0.68, y: 1.3, z: 1.33, metal: 0.45 }));
  }
  warehouse.add(box(1.7, 2.1, 0.1, 0x10151a, { x: 1.6, y: 1.05, z: 1.34 })); // 열린 문
  const whSign = signMesh('창고', { w: 1.8 });
  whSign.position.set(-0.8, 3.15, 1.0);
  warehouse.add(whSign);
  group.add(warehouse);
  colliders.push(aabb(warehousePos.x, warehousePos.z, 6.1, 2.7));

  /* 왕고철 NPC (판매대 옆 의자) */
  const npcPos = new THREE.Vector3(10.5, 0, 1.6);
  const npc = new THREE.Group();
  npc.position.copy(npcPos);
  npc.rotation.y = -Math.PI / 2.4;
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.26, 0.34, 0.95, 12),
    new THREE.MeshStandardMaterial({ color: 0x4a5d3a, roughness: 0.95 }),
  );
  body.position.y = 0.95;
  body.castShadow = true;
  npc.add(body);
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
  const brim = new THREE.Mesh(
    new THREE.CylinderGeometry(0.34, 0.34, 0.03, 16),
    hat.material,
  );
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
  const npcSign = signMesh('왕고철', { w: 1.15, h: 0.36, bg: '#2b2620', fg: '#f2b705' });
  npcSign.position.set(0, 2.35, 0);
  npc.add(npcSign);
  group.add(npc);
  colliders.push(aabb(npcPos.x, npcPos.z, 0.8, 0.8));

  /* 고철 더미들 */
  const rnd = seeded(777);
  const pileSpots = [
    [-13.5, 7.5, 2.4], [13.5, 7.5, 2.4], [-14.5, -1, 2.0], [14.5, -8.5, 2.2], [-10.5, -9, 2.4], [10.5, -9.2, 2.2],
  ];
  const scrapColors = [0x6b4a33, 0x7a7f85, 0x8a5a3b, 0x555b61, 0x9c6b46];
  for (const [px, pz, pr] of pileSpots) {
    const pile = new THREE.Group();
    pile.position.set(px, 0, pz);
    const mound = new THREE.Mesh(
      new THREE.ConeGeometry(pr, pr * 0.62, 9),
      new THREE.MeshStandardMaterial({ color: 0x5e4c38, roughness: 1, flatShading: true }),
    );
    mound.position.y = pr * 0.31;
    mound.castShadow = mound.receiveShadow = true;
    pile.add(mound);
    for (let i = 0; i < 16; i += 1) {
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
    group.add(pile);
    colliders.push(aabb(px, pz, pr * 1.55, pr * 1.55));
  }

  /* 타이어 더미 + 드럼통 + 작업대 장식 */
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x1c1c1e, roughness: 0.95 });
  for (const [tx, tz] of [[-6.5, -6], [12.8, -8.6]]) {
    for (let i = 0; i < 3; i += 1) {
      const tire = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.14, 10, 22), tireMat);
      tire.rotation.x = Math.PI / 2;
      tire.position.set(tx + (rnd() - 0.5) * 0.12, 0.15 + i * 0.27, tz + (rnd() - 0.5) * 0.12);
      tire.castShadow = true;
      group.add(tire);
    }
    colliders.push(aabb(tx, tz, 1.0, 1.0));
  }
  for (const [bx, bz, c] of [[-14.5, -8, 0x74563a], [-13.7, -8.4, 0x3f5a68], [14.6, 0.5, 0x6e3b2e]]) {
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.32, 0.92, 14),
      new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, metalness: 0.4 }),
    );
    barrel.position.set(bx, 0.46, bz);
    barrel.castShadow = true;
    group.add(barrel);
    colliders.push(aabb(bx, bz, 0.7, 0.7));
  }
  const bench = new THREE.Group();
  bench.position.set(0, 0, 8.6);
  bench.rotation.y = 0.5;
  bench.add(box(2.0, 0.1, 0.8, 0x7a6248, { y: 0.92 }));
  for (const [lx, lz] of [[-0.9, -0.3], [0.9, -0.3], [-0.9, 0.3], [0.9, 0.3]]) {
    bench.add(box(0.09, 0.92, 0.09, 0x4c565e, { x: lx, z: lz, y: 0.46, metal: 0.6 }));
  }
  bench.add(box(0.62, 0.3, 0.34, 0xb03a2e, { x: -0.45, y: 1.12, metal: 0.4, rough: 0.5 })); // 공구함
  group.add(bench);
  colliders.push(aabb(0, 8.6, 2.1, 1.0));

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
  };
}
