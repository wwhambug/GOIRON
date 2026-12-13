import { DEBT_TOTAL, MATERIAL_IDS, STARTING_WAREHOUSE_KG, TOOLS } from '../shared/constants.js';

/** @returns {import('../shared/types.js').GameState} */
export function createState(seed = 20261213) {
  return {
    money: 0,
    debtRemaining: DEBT_TOTAL,
    inventory: Object.fromEntries(MATERIAL_IDS.map((id) => [id, 0])),
    warehouseCapacityKg: STARTING_WAREHOUSE_KG,
    toolId: 'nail-clipper',
    skillPoints: 0,
    unlockedNodes: [],
    respecCount: 0,
    prestigeCount: 0,
    totalEarned: 0,
    skillPointsGranted: 0,
    carsDestroyed: 0,
    carSpawnIndex: 0,
    tutorialStep: 0,
    lastSeenAt: null,
    unlockedSectors: [], // prestige unlock flags, e.g. 'factory'
    seed,
  };
}

export function currentTool(state) {
  return TOOLS.find((t) => t.id === state.toolId) ?? TOOLS[0];
}

export function nextTool(state) {
  const idx = TOOLS.findIndex((t) => t.id === state.toolId);
  return TOOLS[idx + 1] ?? null;
}

export function warehouseUsedKg(state) {
  return Object.values(state.inventory).reduce((sum, kg) => sum + kg, 0);
}

/**
 * Derived stats = base + skill node effects + prestige multiplier.
 * Node effects are summed by the skill map module to avoid a cycle;
 * the engine passes them in.
 */
export function derivedStats(state, nodeEffects = {}) {
  const prestigeMult = 1 + state.prestigeCount * 0.5;
  return {
    power: (currentTool(state).power + (nodeEffects.powerBonus ?? 0)) * prestigeMult,
    priceMultiplier: (1 + (nodeEffects.priceBonus ?? 0)) * prestigeMult,
    autoRate: nodeEffects.autoRate ?? 0, // kg/sec auto-dismantle, MVP: unused by scene yet
    rarityBonus: nodeEffects.rarityBonus ?? 0,
  };
}
