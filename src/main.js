import { GameEngine } from './game/engine.js';
import { initScene } from './scene/index.js';
import { mountUi } from './ui/app.js';
import { formatWon } from './ui/viewmodel.js';

const engine = new GameEngine({ storage: window.localStorage });
const scene = initScene(document.querySelector('#scene'), engine);

// Offline automation earnings since the last visit.
const offline = engine.applyOffline();
engine.spawnCar();
scene.spawnCar(engine.currentCar.tier ?? 0);

const ui = mountUi(document.querySelector('#ui'), engine, {
  onToolChanged: (toolId) => scene.setTool(toolId),
});

if (offline.earned > 0 || offline.producedKg > 0) {
  ui.log(
    `🤖 자리 비운 동안 자동화 수익: +${formatWon(offline.earned)}, ` +
    `고철 ${offline.storedKg.toFixed(1)}kg 적재 (최대 8시간·효율 50%)`,
  );
}

// Automation tick: 1s. Re-render only the numbers that move.
setInterval(() => {
  const result = engine.tick(1);
  if (result.producedKg > 0) ui.render();
}, 1000);
