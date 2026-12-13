import { CAR_TIERS, MATERIAL_IDS, PART_BY_ID, RARE_CARS, SHELL_PART_IDS } from '../shared/constants.js';
import { dailyMultiplier } from './economy.js';
import { rngFor } from './rng.js';
import { currentTool } from './state.js';

/**
 * Car progression: 경차→세단→SUV→트럭→버스, plus rare cars
 * (올드카/탱크) that can roll in during a market spike.
 * Pure functions where possible so progression is unit-testable.
 */

/** Highest tier the player has unlocked (tool power + cars destroyed). */
export function unlockedTier(state) {
  const power = currentTool(state).power;
  let best = 0;
  for (const car of CAR_TIERS) {
    if (power >= car.requiredPower && (state.carsDestroyed ?? 0) >= car.unlockCars) {
      best = car.tier;
    }
  }
  return best;
}

export function tierDef(tier) {
  return CAR_TIERS[Math.min(Math.max(tier, 0), CAR_TIERS.length - 1)];
}

/** Part HP: tougher parts and higher tiers take more hits. */
export function partMaxHp(part, durabilityScale) {
  return Math.ceil(part.requiredPower * 3 * durabilityScale);
}

/**
 * Build a car instance with per-part HP.
 * def is a CAR_TIERS or RARE_CARS entry.
 */
export function buildCar(def, { rareKind = null } = {}) {
  const parts = [...def.partIds, ...SHELL_PART_IDS].map((partId) => {
    const part = PART_BY_ID[partId];
    const maxHp = partMaxHp(part, def.durabilityScale);
    return {
      partId,
      name: part.name,
      material: part.material,
      rarity: part.rarity,
      requiredPower: part.requiredPower,
      weightKg: Math.round(part.weightKg * def.weightScale * 10) / 10,
      hp: maxHp,
      maxHp,
      detached: false,
    };
  });
  return {
    tier: def.tier ?? null,
    rareKind,
    name: def.name,
    rewardScale: def.rewardScale,
    parts,
  };
}

export function carRemaining(car) {
  return car.parts.filter((p) => !p.detached).length;
}

export function isCarDestroyed(car) {
  return carRemaining(car) === 0;
}

/**
 * Hit a part with the current tool power.
 * Returns { ok, damage, detached, part } — detached=true when HP hits 0,
 * at which point the caller routes the scrap through onPartDetached.
 */
export function hitPart(car, partId, power) {
  const part = car?.parts.find((p) => p.partId === partId);
  if (!part) return { ok: false, reason: 'no-part' };
  if (part.detached) return { ok: false, reason: 'already-detached' };
  if (power < part.requiredPower) {
    return { ok: false, reason: 'tool-too-weak', requiredPower: part.requiredPower };
  }
  const damage = power;
  part.hp = Math.max(0, part.hp - damage);
  const detached = part.hp === 0;
  if (detached) part.detached = true;
  return { ok: true, damage, detached, part };
}

/** True when any material is spiking today (multiplier >= 1.6). */
export function isSpikeToday(seed, date = new Date()) {
  return MATERIAL_IDS.some((id) => dailyMultiplier(seed, id, date) >= 1.6);
}

export const RARE_BASE_CHANCE = 0.05;
export const RARE_MAX_CHANCE = 0.25;

/**
 * Roll for a rare car on spawn. Only possible during a spike event;
 * chance grows with the rarity sector bonus. Deterministic per
 * (seed, spawnIndex, date) so tests and saves agree.
 * Returns a RARE_CARS entry or null.
 */
export function rollRareCar({ seed, spawnIndex, date = new Date(), rarityBonus = 0 }) {
  if (!isSpikeToday(seed, date)) return null;
  const day = date.toISOString().slice(0, 10);
  const rng = rngFor(`${seed}:rare:${spawnIndex}:${day}`);
  const chance = Math.min(RARE_MAX_CHANCE, RARE_BASE_CHANCE + rarityBonus);
  if (rng() >= chance) return null;
  return RARE_CARS[Math.floor(rng() * RARE_CARS.length)];
}
