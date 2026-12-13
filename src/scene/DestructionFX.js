/**
 * GOIRON — DestructionFX
 * 도구별 "손맛"을 담당하는 연출 모듈.
 *
 *  - sparks()      : 스파크/불꽃 파티클 (핀셋·렌치 타격, 그라인더 절단)
 *  - shockwave()   : 충격파 링 (크레인·파쇄기)
 *  - dust()        : 먼지 퍼프 (부품이 떨어질 때)
 *  - launchDebris(): 부품을 중력/회전 포물선으로 바닥에 튕겨 떨어뜨리는 물리
 *  - shakeCamera() : 카메라 셰이크 (applyShake를 controls.update() 뒤에 호출)
 *  - floatLabel()  : "보닛 · 9.5kg" 같은 월드 플로팅 라벨
 *
 * 모든 리소스는 dispose()에서 정리된다.
 */

import * as THREE from 'three';

const MAX_PARTICLES = 1200;

function makeGlowTexture() {
  const s = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.3, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class DestructionFX {
  /**
   * @param {THREE.Scene} scene
   * @param {THREE.Camera} camera
   * @param {{ groundY?: number }} options
   */
  constructor(scene, camera, { groundY = 0 } = {}) {
    this.scene = scene;
    this.camera = camera;
    this.groundY = groundY;

    this.root = new THREE.Group();
    this.root.name = 'DestructionFX';
    scene.add(this.root);

    this._tmp = new THREE.Vector3();
    this._tmpColor = new THREE.Color();
    this._clock = 0;

    this._initParticles();

    this.debris = [];
    this.shockwaves = [];
    this.labels = [];
    this.shake = { time: 0, duration: 0, amp: 0, offset: new THREE.Vector3() };

    this.glowTexture = makeGlowTexture();
  }

  /* ---------------- 파티클 풀 ---------------- */

  _initParticles() {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(MAX_PARTICLES * 3);
    const col = new Float32Array(MAX_PARTICLES * 3);
    const size = new Float32Array(MAX_PARTICLES);
    const alpha = new Float32Array(MAX_PARTICLES);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
    geo.setDrawRange(0, MAX_PARTICLES);

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uPixelRatio: { value: Math.min(2, window.devicePixelRatio || 1) } },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uPixelRatio * (320.0 / max(0.001, -mv.z));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 d = gl_PointCoord - vec2(0.5);
          float r2 = dot(d, d);
          if (r2 > 0.25) discard;
          float a = smoothstep(0.25, 0.0, r2) * vAlpha;
          gl_FragColor = vec4(vColor, a);
        }
      `,
    });

    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.root.add(this.points);

    this.pGeo = geo;
    this.pMat = mat;
    this.pPos = pos;
    this.pCol = col;
    this.pSize = size;
    this.pAlpha = alpha;
    this.pState = new Array(MAX_PARTICLES).fill(null).map(() => ({
      life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, gravity: 9, drag: 0.6, grow: 0,
    }));
    this._cursor = 0;
  }

  _emit(x, y, z, color, { speed = 3, size = 0.08, life = 0.5, gravity = 9, drag = 0.8, spread = 1, dir = null, sizeGrow = 0 } = {}) {
    const i = this._cursor;
    this._cursor = (this._cursor + 1) % MAX_PARTICLES;

    const st = this.pState[i];
    st.life = life;
    st.maxLife = life;
    st.gravity = gravity;
    st.drag = drag;
    st.grow = sizeGrow;

    const rx = (Math.random() - 0.5) * 2;
    const ry = (Math.random() - 0.5) * 2;
    const rz = (Math.random() - 0.5) * 2;
    let vx = rx * spread;
    let vy = Math.abs(ry) * spread * 0.9 + 0.35;
    let vz = rz * spread;
    if (dir) {
      vx = dir.x * spread + rx * 0.45;
      vy = dir.y * spread + Math.abs(ry) * 0.6;
      vz = dir.z * spread + rz * 0.45;
    }
    const len = Math.hypot(vx, vy, vz) || 1;
    const s = speed / len;
    st.vx = vx * s;
    st.vy = vy * s;
    st.vz = vz * s;

    this.pPos[i * 3] = x;
    this.pPos[i * 3 + 1] = y;
    this.pPos[i * 3 + 2] = z;

    const c = this._tmpColor.set(color);
    this.pCol[i * 3] = c.r;
    this.pCol[i * 3 + 1] = c.g;
    this.pCol[i * 3 + 2] = c.b;

    this.pSize[i] = size;
    this.pAlpha[i] = 1;
  }

  /**
   * 불똥/스파크 무리.
   * @param {THREE.Vector3} origin
   */
  sparks(origin, {
    color = '#ffc46b', count = 16, speed = 3.4, size = 0.075,
    life = 0.5, gravity = 9.5, spread = 1, dir = null, coolColor = '#fff3c4',
  } = {}) {
    for (let i = 0; i < count; i += 1) {
      const c = i % 3 === 0 ? coolColor : color;
      this._emit(origin.x, origin.y, origin.z, c, { speed: speed * (0.6 + Math.random() * 0.8), size, life: life * (0.6 + Math.random() * 0.8), gravity, spread, dir });
    }
  }

  /** 그라인더 절단 불꽃: 방향을 따라 길게 뿌린다 */
  cutSparks(origin, dir = new THREE.Vector3(0, 1, 0), { amount = 1, color = '#ffb347' } = {}) {
    const count = Math.round(4 * amount);
    for (let i = 0; i < count; i += 1) {
      const hot = Math.random() > 0.35;
      this._emit(origin.x, origin.y, origin.z, hot ? '#fff1b8' : color, {
        speed: 5.2 + Math.random() * 3.2,
        size: 0.05 + Math.random() * 0.045,
        life: 0.28 + Math.random() * 0.3,
        gravity: 11,
        spread: 1,
        dir,
      });
    }
  }

  /** 바닥에 퍼지는 충격파 링 */
  shockwave(position, { color = '#ffd27a', maxRadius = 3.2, life = 0.55, thickness = 0.09, y = null } = {}) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1 - thickness, 1, 64),
      new THREE.MeshBasicMaterial({
        color, transparent: true, opacity: 0.9, side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(position.x, y ?? this.groundY + 0.015, position.z);
    ring.scale.setScalar(0.25);
    this.root.add(ring);
    this.shockwaves.push({ mesh: ring, life, maxLife: life, maxRadius });

    // 공중 섬광
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.glowTexture, color, transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    flash.position.set(position.x, Math.max(position.y, this.groundY + 0.4), position.z);
    flash.scale.setScalar(1.1);
    this.root.add(flash);
    this.shockwaves.push({ mesh: flash, life: life * 0.7, maxLife: life * 0.7, flash: true, maxRadius: 1 });
  }

  /** 먼지 퍼프 */
  dust(position, { count = 10, color = '#8d8377', size = 0.16, life = 0.9 } = {}) {
    for (let i = 0; i < count; i += 1) {
      this._emit(position.x + (Math.random() - 0.5) * 0.3, position.y + 0.05, position.z + (Math.random() - 0.5) * 0.3, color, {
        speed: 0.9 + Math.random() * 0.9,
        size: size * (0.7 + Math.random()),
        life: life * (0.7 + Math.random() * 0.6),
        gravity: -0.4,
        drag: 2.2,
        spread: 1.2,
        sizeGrow: 0.5,
      });
    }
  }

  /** 카메라 셰이크 예약 */
  shakeCamera(amp = 0.16, duration = 0.28) {
    this.shake.amp = Math.max(this.shake.amp, amp);
    this.shake.duration = Math.max(this.shake.duration, duration);
    this.shake.time = Math.max(this.shake.time, duration);
  }

  /**
   * 떨어져 나온 부품을 물리로 굴린다.
   * @param {THREE.Object3D} object 이미 씬에 붙어 있는 부품 그룹
   * @param {{ impulse?: THREE.Vector3, spin?: number, restitution?: number }} options
   */
  launchDebris(object, { impulse = null, spin = 6, restitution = 0.32 } = {}) {
    const box = new THREE.Box3().setFromObject(object);
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(0.08, Math.max(size.x, size.y, size.z) * 0.4);

    const dir = impulse ? impulse.clone() : new THREE.Vector3(
      (Math.random() - 0.5) * 2, 1, (Math.random() - 0.5) * 2,
    );
    const power = 2.4 + Math.random() * 2.2;

    this.debris.push({
      object,
      velocity: new THREE.Vector3(dir.x * power, Math.max(1.6, dir.y * power * 1.4), dir.z * power),
      angular: new THREE.Vector3(
        (Math.random() - 0.5) * spin, (Math.random() - 0.5) * spin, (Math.random() - 0.5) * spin,
      ),
      radius,
      restitution,
      resting: false,
      restTime: 0,
      age: 0,
    });

    // 오래된 파편 정리 (쌓이는 폐차장 느낌은 유지하되 상한을 둔다)
    while (this.debris.length > 48) {
      const old = this.debris.shift();
      this._removeDebris(old);
    }
  }

  _removeDebris(entry) {
    if (!entry || !entry.object) return;
    entry.object.parent && entry.object.parent.remove(entry.object);
    entry.object.traverse && entry.object.traverse((o) => {
      if (o.isMesh && o.geometry) o.geometry.dispose();
    });
  }

  /** 월드 좌표 위에 뜨는 텍스트 라벨 (부품명 · 무게) */
  floatLabel(text, worldPos, { color = '#ffffff', life = 1.5 } = {}) {
    const pad = 16;
    const canvas = document.createElement('canvas');
    const fontSize = 44;
    const ctx0 = canvas.getContext('2d');
    ctx0.font = `700 ${fontSize}px system-ui, -apple-system, "Apple SD Gothic Neo", sans-serif`;
    const textWidth = ctx0.measureText(text).width;

    canvas.width = Math.ceil(textWidth + pad * 2);
    canvas.height = fontSize + pad * 2;

    const ctx = canvas.getContext('2d');
    ctx.font = `700 ${fontSize}px system-ui, -apple-system, "Apple SD Gothic Neo", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(8,10,14,0.85)';
    ctx.strokeText(text, canvas.width / 2, canvas.height / 2);
    ctx.fillStyle = color;
    ctx.fillText(text, canvas.width / 2, canvas.height / 2);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;

    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex, transparent: true, depthWrite: false, depthTest: false,
    }));
    const scale = 0.0035;
    sprite.scale.set(canvas.width * scale, canvas.height * scale, 1);
    sprite.position.copy(worldPos);
    sprite.renderOrder = 10;
    this.root.add(sprite);

    this.labels.push({ sprite, tex, life, maxLife: life });
  }

  /* ---------------- 업데이트 ---------------- */

  update(dt) {
    this._clock += dt;
    this._updateParticles(dt);
    this._updateDebris(dt);
    this._updateShockwaves(dt);
    this._updateLabels(dt);
  }

  _updateParticles(dt) {
    const { pState, pPos, pAlpha, pSize } = this;
    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      const st = pState[i];
      if (st.life <= 0) {
        if (pAlpha[i] !== 0) pAlpha[i] = 0;
        continue;
      }
      st.life -= dt;
      if (st.life <= 0) {
        pAlpha[i] = 0;
        continue;
      }
      const damp = Math.max(0, 1 - st.drag * dt);
      st.vx *= damp;
      st.vz *= damp;
      st.vy = st.vy * damp - st.gravity * dt;

      pPos[i * 3] += st.vx * dt;
      pPos[i * 3 + 1] += st.vy * dt;
      pPos[i * 3 + 2] += st.vz * dt;

      if (pPos[i * 3 + 1] < this.groundY + 0.01) {
        pPos[i * 3 + 1] = this.groundY + 0.01;
        st.vy *= -0.25;
        st.vx *= 0.6;
        st.vz *= 0.6;
      }

      const t = st.life / st.maxLife;
      pAlpha[i] = Math.min(1, t * 1.6);
      if (st.grow) pSize[i] += st.grow * dt;
    }
    this.pGeo.attributes.position.needsUpdate = true;
    this.pGeo.attributes.aColor.needsUpdate = true;
    this.pGeo.attributes.aSize.needsUpdate = true;
    this.pGeo.attributes.aAlpha.needsUpdate = true;
  }

  _updateDebris(dt) {
    for (let i = this.debris.length - 1; i >= 0; i -= 1) {
      const d = this.debris[i];
      d.age += dt;
      if (d.resting) continue;

      d.velocity.y -= 9.81 * dt;
      d.object.position.addScaledVector(d.velocity, dt);
      d.object.rotation.x += d.angular.x * dt;
      d.object.rotation.y += d.angular.y * dt;
      d.object.rotation.z += d.angular.z * dt;

      const floor = this.groundY + d.radius * 0.55;
      if (d.object.position.y <= floor) {
        d.object.position.y = floor;
        if (Math.abs(d.velocity.y) > 0.7) {
          d.velocity.y = -d.velocity.y * d.restitution;
          d.velocity.x *= 0.72;
          d.velocity.z *= 0.72;
          d.angular.multiplyScalar(0.7);
          this.dust(d.object.position, { count: 5, size: 0.12, life: 0.6 });
        } else {
          d.velocity.set(0, 0, 0);
          d.angular.multiplyScalar(0.35);
          d.restTime += dt;
          if (d.restTime > 0.25) d.resting = true;
        }
      }
    }
  }

  _updateShockwaves(dt) {
    for (let i = this.shockwaves.length - 1; i >= 0; i -= 1) {
      const s = this.shockwaves[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.root.remove(s.mesh);
        s.mesh.geometry && s.mesh.geometry.dispose();
        s.mesh.material && s.mesh.material.dispose();
        this.shockwaves.splice(i, 1);
        continue;
      }
      const t = 1 - s.life / s.maxLife;
      if (s.flash) {
        s.mesh.material.opacity = (1 - t) * 0.85;
        s.mesh.scale.setScalar(1.1 + t * 2.4);
      } else {
        const r = 0.3 + t * s.maxRadius;
        s.mesh.scale.setScalar(r);
        s.mesh.material.opacity = (1 - t) * 0.85;
      }
    }
  }

  _updateLabels(dt) {
    for (let i = this.labels.length - 1; i >= 0; i -= 1) {
      const l = this.labels[i];
      l.life -= dt;
      if (l.life <= 0) {
        this.root.remove(l.sprite);
        l.sprite.material.dispose();
        l.tex.dispose();
        this.labels.splice(i, 1);
        continue;
      }
      const t = 1 - l.life / l.maxLife;
      l.sprite.position.y += dt * 0.55;
      l.sprite.material.opacity = t < 0.15 ? t / 0.15 : 1 - Math.max(0, (t - 0.55) / 0.45);
    }
  }

  /** controls.update() 뒤에 호출해서 카메라를 흔든다 */
  applyShake(camera, dt) {
    if (this.shake.time <= 0) return;
    this.shake.time -= dt;
    const k = Math.max(0, this.shake.time / Math.max(0.001, this.shake.duration));
    const amp = this.shake.amp * k * k;
    this.shake.offset.set(
      (Math.random() - 0.5) * amp,
      (Math.random() - 0.5) * amp,
      (Math.random() - 0.5) * amp,
    );
    camera.position.add(this.shake.offset);
    if (this.shake.time <= 0) this.shake.amp = 0;
  }

  clear() {
    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      this.pState[i].life = 0;
      this.pAlpha[i] = 0;
    }
    this.pGeo.attributes.aAlpha.needsUpdate = true;
    this.debris.forEach((d) => this._removeDebris(d));
    this.debris.length = 0;
    this.shockwaves.forEach((s) => {
      this.root.remove(s.mesh);
      s.mesh.geometry && s.mesh.geometry.dispose();
      s.mesh.material && s.mesh.material.dispose();
    });
    this.shockwaves.length = 0;
    this.labels.forEach((l) => {
      this.root.remove(l.sprite);
      l.sprite.material.dispose();
      l.tex.dispose();
    });
    this.labels.length = 0;
  }

  dispose() {
    this.clear();
    this.root.parent && this.root.parent.remove(this.root);
    this.pGeo.dispose();
    this.pMat.dispose();
    this.glowTexture.dispose();
  }
}
