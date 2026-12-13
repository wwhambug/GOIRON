import { pricePerKg, storeScrap } from './economy.js';

/**
 * Automation sector: auto-dismantle crews trickle scrap into the
 * warehouse every second. Overflow is auto-sold at half price so a
 * full warehouse never fully stalls income.
 * Offline earnings run at reduced efficiency with a time cap.
 */

export const OFFLINE_CAP_SECONDS = 8 * 60 * 60; // 8시간
export const OFFLINE_EFFICIENCY = 0.5;
export const OVERFLOW_SELL_RATE = 0.5;

/** Scrap mix the auto crew produces, by weight. */
export const AUTO_MIX = { iron: 0.7, aluminum: 0.2, copper: 0.1 };

/**
 * Advance automation by dtSeconds.
 * stats.autoRate is kg/sec from skill nodes.
 * Mutates state inventory/money. Returns { producedKg, storedKg, earned }.
 */
export function tickAutomation(state, stats, dtSeconds, date = new Date()) {
  const rate = stats?.autoRate ?? 0;
  if (rate <= 0 || dtSeconds <= 0) return { producedKg: 0, storedKg: 0, earned: 0 };
  const producedKg = rate * dtSeconds;
  let storedKg = 0;
  let earned = 0;
  for (const [materialId, share] of Object.entries(AUTO_MIX)) {
    const kg = producedKg * share;
    const { storedKg: stored, overflowKg } = storeScrap(state, materialId, kg);
    storedKg += stored;
    if (overflowKg > 0) {
      earned += overflowKg * pricePerKg(state.seed, materialId, date)
        * (stats.priceMultiplier ?? 1) * OVERFLOW_SELL_RATE;
    }
  }
  earned = Math.floor(earned);
  state.money += earned;
  return { producedKg, storedKg, earned };
}

/**
 * Offline earnings since lastSeenAt. Capped and efficiency-scaled.
 * Returns { seconds, creditedSeconds, producedKg, storedKg, earned }.
 */
export function applyOfflineEarnings(state, stats, now = Date.now(), date = new Date()) {
  const last = state.lastSeenAt;
  state.lastSeenAt = now;
  if (!last || now <= last) {
    return { seconds: 0, creditedSeconds: 0, producedKg: 0, storedKg: 0, earned: 0 };
  }
  const seconds = Math.floor((now - last) / 1000);
  const creditedSeconds = Math.min(seconds, OFFLINE_CAP_SECONDS) * OFFLINE_EFFICIENCY;
  const result = tickAutomation(state, stats, creditedSeconds, date);
  return { seconds, creditedSeconds, ...result };
}
