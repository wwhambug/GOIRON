/**
 * src/scene — 게임 엔진과 씬을 잇는 어댑터.
 *
 * `initScene(container, engine)`은 뮤즈가 합의한 씬 인터페이스다:
 *   handle.spawnCar(tier)  - 엔진에 차량 스폰을 알리고 3D 차를 배치
 *   handle.setTool(toolId) - 도구 교체
 *   handle.dispose()       - 렌더러/리스너 정리
 *
 * 부품이 떨어지면 씬이 `bus.emit('part:detached', { partId, material, weightKg, rarity, screenPos })`
 * 를 쏘고, GameEngine이 그걸 받아 돈·창고를 계산한다.
 */

import { bus } from '../shared/events.js';
import ScrapScene from './ScrapScene.js';

export function initScene(container, engine) {
  const scene = new ScrapScene(container, {
    tier: 0,
    // 현재 도구 힘은 게임 엔진이 단일 출처 (스킬/프레스티지 배율 포함)
    getToolPower: () => {
      try {
        return engine && typeof engine.stats === 'function' ? engine.stats().power : 1;
      } catch (err) {
        console.warn('[scene] tool power 조회 실패', err);
        return 1;
      }
    },
    getToolId: () => (engine && engine.state ? engine.state.toolId : 'tweezers'),
  });

  const offTool = bus.on('tool:changed', ({ toolId }) => scene.setTool(toolId));
  const offPrestige = bus.on('prestige', () => {
    // 프레스티지: 새 차를 넣고 도구 상태를 엔진에서 다시 읽는다
    scene.setTool(engine && engine.state ? engine.state.toolId : 'tweezers');
    scene.spawnCar(0);
  });

  return {
    scene,
    spawnCar(tier = 0) {
      if (engine && typeof engine.spawnCar === 'function') engine.spawnCar(tier);
      const rareKind = engine && engine.currentCar ? engine.currentCar.rareKind : null;
      scene.spawnCar(tier, rareKind);
      return scene.car;
    },
    setTool(toolId) {
      scene.setTool(toolId);
    },
    reset() {
      scene.spawnCar(0);
    },
    dispose() {
      offTool();
      offPrestige();
      scene.dispose();
    },
  };
}

export { ScrapScene };
export default initScene;
