import { MATERIALS } from '../shared/constants.js';
import { rngFor } from './rng.js';
import { warehouseUsedKg } from './state.js';

/**
 * Daily market multiplier per material: fixed base price x 0.7~1.8.
 * Deterministic per (seed, date, material) so every client agrees and
 * 왕고철's "폭등 예고" events can be derived from tomorrow's values.
 */
export function dailyMultiplier(seed, materialId, date = new Date()) {
  const day = date.toISOString().slice(0, 10);
  const roll = rngFor(`${seed}:${day}:${materialId}`)();
  return 0.7 + roll * 1.1; // 0.7 ~ 1.8
}

export function pricePerKg(seed, materialId, date = new Date()) {
  return MATERIALS[materialId].basePrice * dailyMultiplier(seed, materialId, date);
}

/** True when tomorrow's multiplier spikes — 왕고철 NPC warning hook. */
export function isSpikeTomorrow(seed, materialId, date = new Date()) {
  const tomorrow = new Date(date.getTime() + 24 * 60 * 60 * 1000);
  return dailyMultiplier(seed, materialId, tomorrow) >= 1.6;
}

/**
 * Add detached scrap to the warehouse.
 * Returns { storedKg, overflowKg } — overflow is lost (창고 제한),
 * which is what stops "존버" from being the only strategy.
 */
export function storeScrap(state, materialId, weightKg) {
  const free = Math.max(0, state.warehouseCapacityKg - warehouseUsedKg(state));
  const storedKg = Math.min(free, weightKg);
  state.inventory[materialId] += storedKg;
  return { storedKg, overflowKg: weightKg - storedKg };
}

/**
 * Sell scrap. materialId omitted = sell everything.
 * Returns { earned, soldKg }.
 */
export function sellScrap(state, { materialId = null, priceMultiplier = 1, date = new Date() } = {}) {
  const ids = materialId ? [materialId] : Object.keys(state.inventory);
  let earned = 0;
  let soldKg = 0;
  for (const id of ids) {
    const kg = state.inventory[id] ?? 0;
    if (kg <= 0) continue;
    earned += kg * pricePerKg(state.seed, id, date) * priceMultiplier;
    soldKg += kg;
    state.inventory[id] = 0;
  }
  earned = Math.floor(earned);
  state.money += earned;
  return { earned, soldKg };
}

/** Skill points are earned from lifetime earnings milestones. */
export function skillPointsForEarnings(totalEarned) {
  // 1 point per doubling past the first 10,000 KRW.
  if (totalEarned < 10000) return 0;
  return Math.floor(Math.log2(totalEarned / 10000)) + 1;
}
