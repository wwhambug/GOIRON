import { MATERIALS, MATERIAL_IDS } from '../shared/constants.js';
import { dailyMultiplier, isSpikeTomorrow } from './economy.js';

/**
 * 왕고철 영감님 NPC lines: tutorial guidance + market spike warnings.
 * Pure function of state/date so the UI just renders the result.
 */

export const TUTORIAL_STEPS = [
  '어이, 신입. 내 차 긁어먹은 빚 1억, 손톱깎이 하나로 갚아봐라. 부품 하나하나 갈아서 떨어뜨려.',
  '뜯은 고철은 창고에 쌓인다. 꽉 차기 전에 팔아라, 버려지는 게 아깝지도 않냐.',
  '돈 모이면 핀셋이랑 렌치부터 사. 손톱깎이로 엔진 블록 가르겠다는 소리는 하지 말고.',
  '스킬맵에서 갈래를 골라라. 파괴·시세·자동화·희귀, 욕심내다 이도 저도 안 된다.',
  '빚 갚는 거 잊지 마라. 이자 대신 내 잔소리가 붙는다.',
];

/** Materials spiking tomorrow, for the warning line. */
export function spikeWarnings(seed, date = new Date()) {
  return MATERIAL_IDS
    .filter((id) => isSpikeTomorrow(seed, id, date))
    .map((id) => MATERIALS[id].name);
}

/** Materials spiking today (rare cars may appear). */
export function spikesToday(seed, date = new Date()) {
  return MATERIAL_IDS
    .filter((id) => dailyMultiplier(seed, id, date) >= 1.6)
    .map((id) => MATERIALS[id].name);
}

/**
 * Current NPC message. Spike warnings outrank tutorial lines once the
 * player is past the first steps.
 * Returns { speaker, text, kind: 'tutorial'|'spike'|'rare'|'debt' }.
 */
export function npcMessage(state, date = new Date()) {
  const speaker = '왕고철 영감님';
  const today = spikesToday(state.seed, date);
  if (today.length > 0 && state.tutorialStep >= 2) {
    return {
      speaker,
      kind: 'spike',
      text: `오늘 ${today.join('·')} 시세가 미쳤다. 이런 날엔 가끔 올드카나 탱크 같은 물건도 들어오니 눈 크게 떠라.`,
    };
  }
  const tomorrow = spikeWarnings(state.seed, date);
  if (tomorrow.length > 0 && state.tutorialStep >= 2) {
    return {
      speaker,
      kind: 'spike',
      text: `내일 ${tomorrow.join('·')} 값이 뛴다더라. 오늘 팔지 말고 창고에 쟁여둬라.`,
    };
  }
  if (state.debtRemaining <= 0) {
    return {
      speaker,
      kind: 'debt',
      text: '빚 다 갚았네. 이제 고철왕 소리 들을 자격은 있다. 환생해서 더 크게 벌어봐라.',
    };
  }
  const step = Math.min(state.tutorialStep ?? 0, TUTORIAL_STEPS.length - 1);
  return { speaker, kind: 'tutorial', text: TUTORIAL_STEPS[step] };
}

/** Advance tutorial based on milestones; returns the new step. */
export function advanceTutorial(state) {
  let step = state.tutorialStep ?? 0;
  if (step === 0 && (state.carsDestroyed ?? 0) >= 1) step = 1;
  if (step === 1 && (state.totalEarned ?? 0) >= 10000) step = 2;
  if (step === 2 && state.toolId !== 'nail-clipper') step = 3;
  if (step === 3 && (state.unlockedNodes?.length ?? 0) >= 1) step = 4;
  state.tutorialStep = step;
  return step;
}
