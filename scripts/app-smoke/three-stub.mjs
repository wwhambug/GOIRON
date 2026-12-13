export * from '../../node_modules/three/build/three.module.js';

export class WebGLRenderer {
  constructor() {
    this.domElement = globalThis.document.createElement('canvas');
    this.shadowMap = { enabled: false, type: 0 };
    this.toneMapping = 0;
    this.toneMappingExposure = 1;
    this.info = { render: {}, memory: {} };
  }
  setPixelRatio() {}
  setSize() {}
  setClearColor() {}
  render(scene, camera) {
    this.frames = (this.frames || 0) + 1;
    if (scene) scene.updateMatrixWorld(true);
    if (camera) camera.updateMatrixWorld(true);
  }
  dispose() {}
}

/* 뮤즈 쪽 환경 반사광(PMREM)용 스텁 — 헤드리스에선 텍스처 없이 통과 */
export class PMREMGenerator {
  constructor(renderer) { this.renderer = renderer; }
  fromScene() { return { texture: null }; }
  fromEquirectangular() { return { texture: null }; }
  dispose() {}
}
