import { PARTS } from './shared/constants.js';
import { GameEngine } from './game/engine.js';
import { initScene } from './scene/stub.js';

const engine = new GameEngine({ storage: window.localStorage });
const scene = initScene(document.querySelector('#scene'), engine);
scene.spawnCar(0);

const statusEl = document.querySelector('#status');
const logEl = document.querySelector('#log');

function render(message = '') {
  const s = engine.state;
  const inv = Object.entries(s.inventory)
    .map(([id, kg]) => `${id} ${kg.toFixed(1)}kg`)
    .join(' · ');
  statusEl.textContent =
    `💰 ${s.money.toLocaleString()}원 · 빚 ${s.debtRemaining.toLocaleString()}원 · ` +
    `도구 ${engine.tool.name} · 스킬포인트 ${Math.floor(s.skillPoints)} · 창고 ${inv}`;
  if (message) logEl.textContent = message;
}

// Debug part buttons simulate scene detachment until the 3D scene lands.
const partsEl = document.querySelector('#parts');
for (const part of PARTS) {
  const btn = document.createElement('button');
  btn.textContent = `${part.name} 뜯기`;
  btn.onclick = () => {
    if (engine.stats().power < part.requiredPower) {
      render(`도구가 약해요. ${part.name}에는 힘 ${part.requiredPower} 필요 (현재 ${engine.stats().power})`);
      return;
    }
    const { storedKg, overflowKg } = engine.onPartDetached({
      partId: part.id,
      material: part.material,
      weightKg: part.weightKg,
      rarity: part.rarity,
      screenPos: null,
    });
    render(`${part.name} 탈거: ${storedKg}kg 적재${overflowKg > 0 ? `, ${overflowKg}kg 창고 초과로 버려짐` : ''}`);
  };
  partsEl.appendChild(btn);
}

document.querySelector('#sell').onclick = () => {
  const { earned } = engine.sellAll();
  render(`판매 완료: +${earned.toLocaleString()}원`);
};
document.querySelector('#tool').onclick = () => {
  const r = engine.buyNextTool();
  render(r.ok ? `도구 업그레이드: ${r.tool.name}` : `구매 실패: ${r.reason}`);
};
document.querySelector('#repay').onclick = () => {
  const r = engine.repayDebt(engine.state.money);
  render(r.ok ? `빚 ${r.paid.toLocaleString()}원 상환, 남은 빚 ${r.remaining.toLocaleString()}원` : '갚을 돈이 없어요');
};
document.querySelector('#prestige').onclick = () => {
  const r = engine.prestige();
  render(r.ok ? `👑 고철왕 프레스티지 ${r.count}회차 시작!` : '빚을 다 갚아야 프레스티지 가능');
};

render();
