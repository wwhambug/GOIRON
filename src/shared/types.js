/**
 * Shared JSDoc types + runtime validation for the scene<->game contract.
 *
 * @typedef {Object} PartDetachedEvent
 * @property {string} partId    - id from PARTS in constants.js
 * @property {string} material  - material id (iron/copper/aluminum/catalyst)
 * @property {number} weightKg  - scrap weight yielded
 * @property {string} rarity    - common | uncommon | rare | epic
 * @property {{x:number, y:number}} [screenPos] - for floating "+₩" text
 *
 * @typedef {Object} GameState
 * @property {number} money
 * @property {number} debtRemaining
 * @property {Object<string, number>} inventory - material id -> kg in warehouse
 * @property {number} warehouseCapacityKg
 * @property {string} toolId
 * @property {number} skillPoints
 * @property {string[]} unlockedNodes - skill node ids in purchase order
 * @property {number} respecCount
 * @property {number} prestigeCount
 * @property {number} carsDestroyed
 * @property {number} carSpawnIndex
 * @property {number} tutorialStep
 * @property {number|null} lastSeenAt - for offline automation earnings
 * @property {string[]} unlockedSectors - prestige unlock flags
 * @property {number} seed - skill map + market seed
 */

import { MATERIALS } from './constants.js';

/**
 * Validate a part:detached payload coming from the scene.
 * Throws TypeError with a readable message on contract violations.
 * @param {PartDetachedEvent} payload
 * @returns {PartDetachedEvent} the same payload, normalized
 */
export function validatePartDetached(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new TypeError('part:detached payload must be an object');
  }
  const { partId, material, weightKg, rarity } = payload;
  if (typeof partId !== 'string' || partId.length === 0) {
    throw new TypeError('part:detached.partId must be a non-empty string');
  }
  if (!MATERIALS[material]) {
    throw new TypeError(`part:detached.material unknown: ${material}`);
  }
  if (typeof weightKg !== 'number' || !(weightKg > 0)) {
    throw new TypeError('part:detached.weightKg must be a positive number');
  }
  return {
    partId,
    material,
    weightKg,
    rarity: rarity ?? 'common',
    screenPos: payload.screenPos ?? null,
  };
}
