/**
 * 1인칭 플레이어 — PointerLock 마우스 시점 + WASD + Shift 달리기.
 * 충돌은 logic.moveWithColliders (원 vs AABB + 울타리 경계).
 *
 * 작업(사포질 등) 중에는 마우스 이동을 제스처로 넘기기 위해
 * lookFrozen을 켜면 시점이 고정된다 (app이 제어).
 */

import * as THREE from 'three';
import { moveWithColliders } from './logic.js';

export class PlayerController {
  constructor(camera, domElement, { colliders, bounds, start = { x: 5.5, z: 4.5 } }) {
    this.camera = camera;
    this.dom = domElement;
    this.colliders = colliders;
    this.bounds = bounds;
    this.pos = { x: start.x, z: start.z };
    this.yaw = Math.atan2(start.x, start.z); // 전방(-sin,-cos)이 원점(차)을 향하게
    this.pitch = -0.06;
    this.radius = 0.36;
    this.eyeHeight = 1.65;
    this.walkSpeed = 3.6;
    this.runSpeed = 6.2;
    this.speedFactor = 1; // 짐 무게 페널티 (app이 설정)
    this.keys = new Set();
    this.locked = false;
    this.lookFrozen = false;
    this.bobTime = 0;
    this.moving = false; // 뷰모델·발소리용
    this.running = false;
    this.walkedMeters = 0; // 누적 이동 거리
    this.onLockChange = () => {};
    this.onMouseMove = () => {}; // (dx, dy) 작업 제스처용
    this.onMouseDown = () => {};
    this.onMouseUp = () => {};

    this._onKeyDown = (e) => {
      this.keys.add(e.code);
    };
    this._onKeyUp = (e) => this.keys.delete(e.code);
    this._onMouseMove = (e) => {
      if (!this.locked) return;
      this.onMouseMove(e.movementX, e.movementY);
      if (this.lookFrozen) return;
      this.yaw -= e.movementX * 0.0021;
      this.pitch -= e.movementY * 0.0021;
      this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch));
    };
    this._onMouseDown = (e) => {
      // 좌클릭=왼손(0), 우클릭=오른손(2)
      if (this.locked && (e.button === 0 || e.button === 2)) this.onMouseDown(e.button);
    };
    this._onMouseUp = (e) => {
      if (e.button === 0 || e.button === 2) this.onMouseUp(e.button);
    };
    this._onContextMenu = (e) => e.preventDefault(); // 우클릭=오른손이라 메뉴 금지
    this._onLockChange = () => {
      this.locked = document.pointerLockElement === this.dom;
      if (!this.locked) this.keys.clear();
      this.onLockChange(this.locked);
    };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('contextmenu', this._onContextMenu);
    document.addEventListener('pointerlockchange', this._onLockChange);
    this.applyCamera(0);
  }

  lock() {
    // Chrome은 포인터락 해제 직후 재요청을 거부할 수 있다 — 조용히 무시
    try {
      const result = this.dom.requestPointerLock?.();
      result?.catch?.(() => {});
    } catch {
      /* noop */
    }
  }

  unlock() {
    if (document.pointerLockElement === this.dom) document.exitPointerLock();
  }

  get position3() {
    return new THREE.Vector3(this.pos.x, this.eyeHeight, this.pos.z);
  }

  applyCamera(bobOffset) {
    this.camera.position.set(this.pos.x, this.eyeHeight + bobOffset, this.pos.z);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    this.camera.rotation.z = 0;
  }

  update(dt) {
    let ix = 0;
    let iz = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) iz += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) iz -= 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) ix -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) ix += 1;
    const moving = (ix !== 0 || iz !== 0) && this.locked;
    this.moving = moving;
    this.running = moving && (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'));
    if (moving) {
      const len = Math.hypot(ix, iz);
      ix /= len;
      iz /= len;
      const running = this.running;
      const speed = (running ? this.runSpeed : this.walkSpeed) * this.speedFactor;
      const sin = Math.sin(this.yaw);
      const cos = Math.cos(this.yaw);
      // 전방 = (-sin, -cos), 우측 = (cos, -sin)
      const dx = (-sin * iz + cos * ix) * speed * dt;
      const dz = (-cos * iz - sin * ix) * speed * dt;
      const before = { x: this.pos.x, z: this.pos.z };
      moveWithColliders(this.pos, { x: dx, z: dz }, this.radius, this.colliders, this.bounds);
      this.walkedMeters += Math.hypot(this.pos.x - before.x, this.pos.z - before.z);
      this.bobTime += dt * (running ? 11 : 8);
    }
    const bob = moving ? Math.sin(this.bobTime) * 0.035 : 0;
    this.applyCamera(bob);
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('mousemove', this._onMouseMove);
    window.removeEventListener('mousedown', this._onMouseDown);
    window.removeEventListener('mouseup', this._onMouseUp);
    window.removeEventListener('contextmenu', this._onContextMenu);
    document.removeEventListener('pointerlockchange', this._onLockChange);
  }
}
