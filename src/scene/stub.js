/**
 * Scene interface stub — 찰떡이 Three.js 씬으로 교체할 자리.
 *
 * Contract:
 *   initScene(container, engine)  - build renderer/scene, return handle
 *   handle.spawnCar(tier)         - place a scrap car of the given tier
 *   handle.setTool(toolId)        - swap the visible tool / interaction mode
 *   scene emits bus 'part:detached' { partId, material, weightKg, rarity, screenPos }
 *
 * Until the real scene lands, this stub renders nothing and the debug
 * buttons in main.js simulate part detachment.
 */
export function initScene(container, engine) {
  container.textContent = '🚗 Three.js 씬 자리 (찰떡 담당) — 지금은 디버그 버튼으로 부품 탈거를 시뮬레이션해요.';
  return {
    spawnCar(tier) {
      return engine.spawnCar(tier);
    },
    setTool(toolId) {
      engine.setTool(toolId);
    },
    dispose() {},
  };
}
