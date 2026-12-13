import { CAR_TIERS, DEBT_TOTAL } from '../shared/constants.js';
import { bus } from '../shared/events.js';
import { validatePartDetached } from '../shared/types.js';
import { sellScrap, skillPointsForEarnings, storeScrap } from './economy.js';
import { createSaver, memoryStorage } from './save.js';
import {
  canPurchase,
  isVisible,
  listNodes,
  purchaseNode,
  respecLastNode,
  totalNodeEffects,
} from './skillmap.js';
import { createState, currentTool, derivedStats, nextTool, warehouseUsedKg } from './state.js';

/**
 * Game engine facade. The scene (찰떡) talks to this through the shared
 * event bus plus three direct calls agreed in planning:
 *   spawnCar(tier)   - ask the scene for a car, returns its part list
 *   setTool(toolId)  - after buying a tool upgrade
 *   onPartDetached() - scene reports a detached part (also via bus)
 */
export class GameEngine {
  constructor({ storage, seed } = {}) {
    this.saver = createSaver(storage ?? memoryStorage());
    this.state = this.saver.load() ?? createState(seed);
    this.totalEarned = this.state.totalEarned ?? 0;
    this.currentCar = null;
    bus.on('part:detached', (payload) => this.onPartDetached(payload));
  }

  save() {
    this.state.totalEarned = this.totalEarned;
    this.saver.save(this.state);
  }

  stats() {
    return derivedStats(this.state, totalNodeEffects(this.state));
  }

  /** Scene entry point: a part came off the car. */
  onPartDetached(payload) {
    const part = validatePartDetached(payload);
    const { storedKg, overflowKg } = storeScrap(this.state, part.material, part.weightKg);
    bus.emit('scrap:changed', {
      inventory: { ...this.state.inventory },
      usedKg: warehouseUsedKg(this.state),
      capacityKg: this.state.warehouseCapacityKg,
      storedKg,
      overflowKg,
      screenPos: part.screenPos,
    });
    this.save();
    return { storedKg, overflowKg };
  }

  sellAll(date = new Date()) {
    const { earned, soldKg } = sellScrap(this.state, {
      priceMultiplier: this.stats().priceMultiplier,
      date,
    });
    if (earned > 0) {
      this.totalEarned += earned;
      const shouldHave = skillPointsForEarnings(this.totalEarned);
      const alreadyGranted = this.state.skillPointsGranted ?? 0;
      if (shouldHave > alreadyGranted) {
        this.state.skillPoints += shouldHave - alreadyGranted;
        this.state.skillPointsGranted = shouldHave;
      }
      bus.emit('money:changed', { money: this.state.money, delta: earned, reason: 'sell' });
    }
    this.save();
    return { earned, soldKg };
  }

  buyNextTool() {
    const tool = nextTool(this.state);
    if (!tool) return { ok: false, reason: 'max-tool' };
    if (this.state.money < tool.cost) return { ok: false, reason: 'not-enough-money' };
    this.state.money -= tool.cost;
    this.setTool(tool.id);
    bus.emit('money:changed', { money: this.state.money, delta: -tool.cost, reason: 'tool' });
    this.save();
    return { ok: true, tool };
  }

  setTool(toolId) {
    this.state.toolId = toolId;
    bus.emit('tool:changed', { toolId });
  }

  /** Pay down 왕고철's debt. Returns remaining debt. */
  repayDebt(amount) {
    const pay = Math.min(amount, this.state.money, this.state.debtRemaining);
    if (pay <= 0) return { ok: false, reason: 'nothing-to-pay', remaining: this.state.debtRemaining };
    this.state.money -= pay;
    this.state.debtRemaining -= pay;
    bus.emit('debt:paid', { remaining: this.state.debtRemaining });
    this.save();
    return { ok: true, paid: pay, remaining: this.state.debtRemaining };
  }

  canPrestige() {
    return this.state.debtRemaining <= 0;
  }

  /**
   * Prestige ('고철왕'): debt resets, progress resets, permanent
   * multiplier grows via prestigeCount (see derivedStats).
   */
  prestige() {
    if (!this.canPrestige()) return { ok: false, reason: 'debt-remaining' };
    const count = this.state.prestigeCount + 1;
    const seed = this.state.seed;
    this.state = createState(seed);
    this.state.prestigeCount = count;
    this.totalEarned = 0;
    bus.emit('prestige', { count });
    this.save();
    return { ok: true, count };
  }

  spawnCar(tier = 0) {
    const car = CAR_TIERS[tier] ?? CAR_TIERS[0];
    this.currentCar = { tier: car.tier, name: car.name, partIds: [...car.partIds] };
    bus.emit('car:spawned', { ...this.currentCar });
    return this.currentCar;
  }

  // --- skill map passthroughs for the UI ---
  skillNodes(maxRing = 6) {
    return listNodes(this.state.seed, maxRing).map((node) => ({
      ...node,
      unlocked: node.id === 'core' || this.state.unlockedNodes.includes(node.id),
      visible: isVisible(this.state, node.id),
      purchasable: canPurchase(this.state, node.id).ok,
    }));
  }

  buyNode(id) {
    const result = purchaseNode(this.state, id);
    if (result.ok) this.save();
    return result;
  }

  respec() {
    const result = respecLastNode(this.state);
    if (result.ok) this.save();
    return result;
  }

  get debtTotal() {
    return DEBT_TOTAL;
  }

  get tool() {
    return currentTool(this.state);
  }
}
