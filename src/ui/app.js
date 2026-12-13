import { bus } from '../shared/events.js';
import { attachSkillmap } from './skillmap.js';
import { carModel, formatWon, hudModel, marketRows, skillmapModel } from './viewmodel.js';

/**
 * DOM game UI: HUD, market sell panel, tool/debt/prestige actions,
 * current-car part buttons (debug detach until the 3D scene lands),
 * 왕고철 NPC box, and the canvas skill map.
 */
export function mountUi(root, engine, { onToolChanged = () => {} } = {}) {
  root.innerHTML = `
    <section class="panel hud">
      <div class="hud-main">
        <div class="money" id="ui-money"></div>
        <div class="debt">
          <span id="ui-debt"></span>
          <div class="bar"><div id="ui-debt-bar"></div></div>
        </div>
      </div>
      <div class="hud-sub" id="ui-hud-sub"></div>
      <div class="bar warehouse"><div id="ui-warehouse-bar"></div></div>
    </section>
    <section class="panel npc" id="ui-npc"></section>
    <section class="panel car">
      <h2 id="ui-car-name"></h2>
      <div class="bar"><div id="ui-car-bar"></div></div>
      <div id="ui-car-progress" class="muted"></div>
      <div class="parts" id="ui-parts"></div>
    </section>
    <section class="panel market">
      <h2>고철 시세</h2>
      <div id="ui-market"></div>
      <button id="ui-sell-all" class="primary">전부 팔기</button>
    </section>
    <section class="panel actions">
      <button id="ui-tool"></button>
      <button id="ui-repay-half">빚 절반 갚기</button>
      <button id="ui-repay-all">빚 전액 갚기</button>
      <button id="ui-prestige">👑 프레스티지 (고철왕)</button>
    </section>
    <section class="panel skillmap">
      <h2>스킬맵 <span class="muted" id="ui-sp"></span></h2>
      <canvas id="ui-skill-canvas" width="720" height="520"></canvas>
      <div class="muted">드래그 이동 · 휠 줌 · 빛나는 노드 클릭 구매 · 점선 노드는 포인트 부족 · 최근 노드 클릭 회수(왕고철 수수료)</div>
      <div id="ui-node-info"></div>
    </section>
    <section class="panel log" id="ui-log" aria-live="polite"></section>
  `;

  const $ = (id) => root.querySelector(id);
  const logEl = $('#ui-log');
  let nodesCache = skillmapModel(engine);

  function log(message) {
    logEl.textContent = message;
  }

  function render() {
    const hud = hudModel(engine);
    $('#ui-money').textContent = `💰 ${hud.moneyText}`;
    $('#ui-debt').textContent = `빚 ${hud.debtText} (상환 ${hud.debtPaidPercent.toFixed(1)}%)`;
    $('#ui-debt-bar').style.width = `${hud.debtPaidPercent}%`;
    $('#ui-hud-sub').textContent =
      `🔧 ${hud.toolName} (파괴력 ${hud.toolPower.toFixed(1)}) · ⭐ 스킬포인트 ${hud.skillPoints} · ` +
      `창고 ${hud.warehouseText} · 완파 ${hud.carsDestroyed}대` +
      (hud.autoRate > 0 ? ` · 🤖 자동화 ${hud.autoRate.toFixed(2)}kg/초` : '') +
      (hud.prestigeCount > 0 ? ` · 👑 프레스티지 ${hud.prestigeCount}회` : '');
    $('#ui-warehouse-bar').style.width = `${hud.warehousePercent}%`;
    $('#ui-sp').textContent = `(보유 ${hud.skillPoints}pt)`;

    const npc = engine.npc();
    $('#ui-npc').innerHTML = '';
    const npcTitle = document.createElement('strong');
    npcTitle.textContent = `👴 ${npc.speaker}`;
    const npcText = document.createElement('div');
    npcText.textContent = npc.text;
    $('#ui-npc').append(npcTitle, npcText);

    const car = carModel(engine);
    if (car) {
      $('#ui-car-name').textContent = car.isRare ? `✨ 희귀차: ${car.name}` : `🚗 ${car.name}`;
      $('#ui-car-bar').style.width = `${car.progressPercent}%`;
      $('#ui-car-progress').textContent = car.progressText;
      const partsEl = $('#ui-parts');
      partsEl.innerHTML = '';
      for (const part of car.parts) {
        const btn = document.createElement('button');
        btn.className = 'part';
        btn.disabled = part.detached;
        btn.innerHTML = '';
        const label = document.createElement('span');
        label.textContent = part.detached
          ? `✅ ${part.name}`
          : `${part.name} · ${part.weightText}${part.tooStrong ? ` (힘 ${part.requiredPower} 필요)` : ''}`;
        const hp = document.createElement('span');
        hp.className = 'hp';
        const hpFill = document.createElement('span');
        hpFill.style.width = `${part.hpPercent}%`;
        hp.appendChild(hpFill);
        btn.append(label, hp);
        btn.onclick = (e) => {
          const r = engine.hitPart(part.partId, { x: e.clientX, y: e.clientY });
          if (!r.ok) {
            log(r.reason === 'tool-too-weak'
              ? `도구가 약해요. ${part.name}에는 힘 ${r.requiredPower} 필요`
              : '이미 뜯은 부품이에요');
          } else if (r.detached) {
            log(`${part.name} 탈거! ${part.weightText} 적재${r.overflowKg > 0 ? ` (${r.overflowKg.toFixed(1)}kg 창고 초과)` : ''}`);
          } else {
            log(`${part.name} 타격! 내구도 ${r.part.hp}/${r.part.maxHp}`);
          }
          render();
        };
        partsEl.appendChild(btn);
      }
    }

    const marketEl = $('#ui-market');
    marketEl.innerHTML = '';
    for (const row of marketRows(engine)) {
      const div = document.createElement('div');
      div.className = 'market-row';
      const info = document.createElement('span');
      info.textContent =
        `${row.rare ? '✨' : ''}${row.name} ${row.kgText} · ${row.priceText} · 시세 ${row.multiplierText}` +
        (row.spiking ? ' 🔥폭등' : '') + ` · 총 ${row.totalText}`;
      const btn = document.createElement('button');
      btn.textContent = '팔기';
      btn.disabled = !row.sellable;
      btn.onclick = () => {
        const { earned } = engine.sellMaterial(row.id);
        log(`${row.name} 판매: +${formatWon(earned)}`);
        render();
      };
      div.append(info, btn);
      marketEl.appendChild(div);
    }

    const toolBtn = $('#ui-tool');
    if (hud.nextTool) {
      toolBtn.textContent = `다음 도구: ${hud.nextTool.name} (${hud.nextTool.costText})`;
      toolBtn.disabled = !hud.nextTool.affordable;
    } else {
      toolBtn.textContent = '도구 최종 단계 (파쇄기)';
      toolBtn.disabled = true;
    }
    $('#ui-prestige').disabled = !hud.canPrestige;
    nodesCache = skillmapModel(engine);
  }

  $('#ui-sell-all').onclick = () => {
    const { earned, soldKg } = engine.sellAll();
    log(earned > 0 ? `전부 판매: +${formatWon(earned)} (${soldKg.toFixed(1)}kg)` : '팔 고철이 없어요');
    render();
  };
  $('#ui-tool').onclick = () => {
    const r = engine.buyNextTool();
    if (r.ok) {
      onToolChanged(r.tool.id);
      log(`도구 업그레이드: ${r.tool.name}!`);
    } else {
      log('돈이 부족해요');
    }
    render();
  };
  $('#ui-repay-half').onclick = () => {
    const r = engine.repayDebt(Math.floor(engine.state.money / 2));
    log(r.ok ? `빚 ${formatWon(r.paid)} 상환, 남은 빚 ${formatWon(r.remaining)}` : '갚을 돈이 없어요');
    render();
  };
  $('#ui-repay-all').onclick = () => {
    const r = engine.repayDebt(engine.state.money);
    log(r.ok ? `빚 ${formatWon(r.paid)} 상환, 남은 빚 ${formatWon(r.remaining)}` : '갚을 돈이 없어요');
    render();
  };
  $('#ui-prestige').onclick = () => {
    const r = engine.prestige();
    log(r.ok
      ? `👑 고철왕 프레스티지 ${r.count}회차! 공장 섹터 해금, 배율 상승`
      : '빚을 다 갚아야 프레스티지 가능');
    render();
  };

  const REASON_TEXT = {
    'not-enough-points': '스킬포인트가 부족해요 (고철을 팔아 벌거나 완파 보너스)',
    'not-adjacent': '이미 해금한 노드에 붙은 노드만 살 수 있어요',
    'already-unlocked': '이미 해금한 노드예요 (최근 노드만 회수 가능)',
    'invalid-node': '살 수 없는 노드예요',
  };
  function nodeInfoText(node) {
    const stateText = node.unlocked
      ? (node.isLastUnlocked ? '해금됨 · 클릭하면 회수' : '해금됨')
      : node.purchasable
        ? '구매 가능 · 클릭!'
        : node.adjacent
          ? `포인트 부족 (보유 ${Math.floor(engine.state.skillPoints)}pt)`
          : '아직 닿지 않음';
    return `${node.label} · ${node.effectText} · 비용 ${node.cost}pt · ${stateText}`;
  }
  attachSkillmap($('#ui-skill-canvas'), () => nodesCache, (node) => {
    const info = $('#ui-node-info');
    if (node.isLastUnlocked) {
      const r = engine.respec();
      log(r.ok
        ? `${node.label} 회수: ${r.refund.toFixed(1)}pt 환불 (왕고철 수수료 ${(r.feeRate * 100).toFixed(0)}%)`
        : '회수할 노드가 없어요');
    } else if (node.purchasable) {
      const r = engine.buyNode(node.id);
      log(r.ok ? `${node.label} 해금! ${node.effectText}` : `구매 실패: ${REASON_TEXT[r.reason] ?? r.reason}`);
    } else {
      // 클릭이 먹통으로 느껴지지 않게 이유를 항상 보여준다
      log(node.adjacent
        ? `${node.label}: 스킬포인트 ${node.cost}pt 필요 (보유 ${Math.floor(engine.state.skillPoints)}pt)`
        : node.unlocked
          ? `${node.label}: 이미 해금됨`
          : `${node.label}: 해금한 노드에 붙은 노드부터 사야 해요`);
      info.textContent = nodeInfoText(node);
      return;
    }
    render();
    const fresh = nodesCache.find((n) => n.id === node.id);
    info.textContent = fresh ? nodeInfoText(fresh) : '';
  }, (node) => {
    $('#ui-node-info').textContent = node ? nodeInfoText(node) : '';
  });

  bus.on('car:destroyed', (e) => {
    log(`🎉 ${e.name} 완파! (총 ${e.carsDestroyed}대, 보너스 스킬포인트 +${e.bonusSkillPoints}) 다음 차 입고`);
  });
  bus.on('car:spawned', (e) => {
    if (e.rare) log(`✨ 희귀차 입고: ${e.name}! 전용 부품이 달려 있어요`);
  });

  render();
  return { render, log };
}
