/**
 * 실물 가방 — 들고 다니고, 내려놓고, 열린 입구에 손으로 부품을 넣는 가방.
 * 내용물은 안에 쌓인 고철 덩어리로 보인다. 수납 판정은 cut.js 순수 로직.
 */

import * as THREE from 'three';
import { bagVolume } from './cut.js';

export const BAG_MOUTH_HEIGHT = 0.78;
const MATERIAL_COLOR = {
  iron: 0x8a8f96, copper: 0xb87333, aluminum: 0xc9ced4,
  catalyst: 0xd8c26a, titanium: 0x9fb4c7, platinum: 0xe8e8f2,
};

export function buildBagMesh() {
  const group = new THREE.Group();
  const canvasMat = new THREE.MeshStandardMaterial({
    color: 0x5d6b3a, roughness: 0.95, side: THREE.DoubleSide,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x46522c, roughness: 0.95, side: THREE.DoubleSide,
  });
  const W = 0.72;
  const D = 0.52;
  const H = BAG_MOUTH_HEIGHT;
  const T = 0.035;
  const wall = (w, h, d, x, y, z, mat = canvasMat) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  wall(W, T, D, 0, T / 2, 0, darkMat); // 바닥
  wall(W, H, T, 0, H / 2, -D / 2 + T / 2); // 뒤
  wall(W, H * 0.82, T, 0, H * 0.41, D / 2 - T / 2); // 앞 (낮아서 입구가 보인다)
  wall(T, H, D, -W / 2 + T / 2, H / 2, 0);
  wall(T, H, D, W / 2 - T / 2, H / 2, 0);
  // 입구 테두리 (접힌 캔버스)
  wall(W + 0.05, 0.07, 0.07, 0, H, -D / 2, darkMat);
  wall(W + 0.05, 0.07, 0.07, 0, H * 0.82, D / 2, darkMat);
  wall(0.07, 0.07, D + 0.05, -W / 2, H, 0, darkMat);
  wall(0.07, 0.07, D + 0.05, W / 2, H, 0, darkMat);
  // 손잡이 끈
  const strapMat = new THREE.MeshStandardMaterial({ color: 0x3a2e1c, roughness: 0.9 });
  for (const s of [-1, 1]) {
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.028, 8, 18, Math.PI), strapMat);
    strap.position.set(s * 0.2, H, -D / 2);
    strap.castShadow = true;
    group.add(strap);
  }
  // 앞주머니
  wall(0.4, 0.3, 0.06, 0, 0.34, D / 2 + 0.03, darkMat);

  const contents = new THREE.Group();
  group.add(contents);

  return {
    group,
    contents,
    mouthLocal: new THREE.Vector3(0, BAG_MOUTH_HEIGHT, 0),
    /** 내용물을 안에 쌓인 덩어리로 다시 그린다. */
    refreshContents(bag) {
      while (contents.children.length) {
        const child = contents.children.pop();
        child.geometry?.dispose();
        child.material?.dispose();
        contents.remove(child);
      }
      const fill = Math.min(1, bagVolume(bag) / bag.capacityVolume);
      bag.items.forEach((item, i) => {
        const size = Math.min(0.5, 0.16 + Math.cbrt(item.weightKg) * 0.11);
        const chunk = new THREE.Mesh(
          new THREE.BoxGeometry(size, size * 0.55, size * 0.8),
          new THREE.MeshStandardMaterial({
            color: MATERIAL_COLOR[item.material] ?? 0x8a8f96,
            roughness: 0.55, metalness: 0.6,
          }),
        );
        const layer = Math.floor(i / 4);
        const slot = i % 4;
        chunk.position.set(
          -0.18 + (slot % 2) * 0.36,
          0.12 + layer * 0.16 + fill * 0.1,
          -0.12 + Math.floor(slot / 2) * 0.24,
        );
        chunk.rotation.set(0.2 * ((i * 7) % 3), i * 0.9, 0.15 * ((i * 5) % 3));
        chunk.castShadow = true;
        contents.add(chunk);
      });
    },
  };
}
