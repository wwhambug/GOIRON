/**
 * Tiny event bus shared between scene and game logic.
 *
 * Contract (agreed with 찰떡):
 *   scene emits  'part:detached'  { partId, material, weightKg, rarity, screenPos }
 *   game emits   'money:changed'  { money, delta, reason }
 *   game emits   'scrap:changed'  { inventory, usedKg, capacityKg }
 *   game emits   'tool:changed'   { toolId }
 *   game emits   'car:spawned'    { tier, name, rareKind, parts, rare }
 *   game emits   'car:destroyed'  { name, tier, rareKind, carsDestroyed, bonusSkillPoints }
 *   game emits   'part:hit'       { partId, hp, maxHp }
 *   game emits   'debt:paid'      { remaining }
 *   game emits   'prestige'       { count, unlockedSectors }
 */

export class EventBus {
  #handlers = new Map();

  on(event, handler) {
    if (!this.#handlers.has(event)) this.#handlers.set(event, new Set());
    this.#handlers.get(event).add(handler);
    return () => this.off(event, handler);
  }

  off(event, handler) {
    this.#handlers.get(event)?.delete(handler);
  }

  emit(event, payload) {
    for (const handler of this.#handlers.get(event) ?? []) {
      handler(payload);
    }
  }
}

export const bus = new EventBus();
