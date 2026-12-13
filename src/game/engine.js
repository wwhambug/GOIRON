import { DEBT_TOTAL, MATERIALS, MATERIAL_IDS } from '../shared/constants.js';
import { bus } from '../shared/events.js';
import { validatePartDetached } from '../shared/types.js';
import { applyOfflineEarnings, tickAutomation } from './automation.js';
import {
  buildCar,
  carRemaining,
  hitPart as hitCarPart,
  isCarDestroyed,
  rollRareCar,
  tierDef,
  unlockedTier,
} from './cars.js';
import {
  dailyMultiplier,
  pricePerKg,
  sellScrap,
  skillPointsForEarnings,
  storeScrap,
} from './economy.js';
import { advanceTutorial, npcMessage } from './npc.js';
import { createSaver, memoryStorage } from './save.js';
import {
  canPurchase,
  isVisible,
  listNodes,
  neighborsOf,
  purchaseNode,
  respecLastNode,
  totalNodeEffects,
} from './skillmap.js';
import { createState, currentTool, derivedStats, nextTool, warehouseUsedKg } from './state.js';

/**
 * Game engine facade. The scene (찰떡) talks to this through the shared
 * event bus plus direct calls agreed in planning:
 *   spawnCar(tier)   - ask for a car, returns its part list
 *   setTool(toolId)  - after buying a tool upgrade
 *   onPartDetached() - scene reports a detached part (also via bus)
 *   hitPart(partId)  - UI/scene hit; routes to onPartDetached at 0 HP
 */
export class GameEngine {
  constructor({ storage, seed } = {}) {
    this.saver = createSaver(storage ?? memoryStorage());
    this.state = this.saver.load() ?? createState(seed);
    this.totalEarned = this.state.totalEarned ?? 0;
    this.currentCar = null;
    this.cars = []; // 폐차장에 동시에 있는 차들 (무한 입고)
    this.carSeq = 0;
    bus.on('part:detached', (payload) => this.onPartDetached(payload));
  }

  save() {
    this.state.totalEarned = this.totalEarned;
    this.state.lastSeenAt = Date.now();
    this.saver.save(this.state);
  }

  stats() {
    return derivedStats(this.state, totalNodeEffects(this.state));
  }

  #grantSkillPoints() {
    const shouldHave = skillPointsForEarnings(this.totalEarned);
    const alreadyGranted = this.state.skillPointsGranted ?? 0;
    if (shouldHave > alreadyGranted) {
      this.state.skillPoints += shouldHave - alreadyGranted;
      this.state.skillPointsGranted = shouldHave;
    }
  }

  #earn(amount, reason) {
    if (amount <= 0) return;
    this.totalEarned += amount;
    this.#grantSkillPoints();
    bus.emit('money:changed', { money: this.state.money, delta: amount, reason });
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
    this.#markDetached(part.partId);
    advanceTutorial(this.state);
    this.save();
    return { storedKg, overflowKg };
  }

  #markDetached(partId, car = this.currentCar) {
    if (!car) return;
    const part = car.parts.find((p) => p.partId === partId && !p.detached);
    if (part) {
      part.detached = true;
      part.hp = 0;
    }
    if (isCarDestroyed(car)) this.#onCarDestroyed(car);
  }

  #onCarDestroyed(car) {
    this.state.carsDestroyed = (this.state.carsDestroyed ?? 0) + 1;
    const bonus = Math.max(1, Math.round(Math.log2(car.rewardScale + 1)));
    this.state.skillPoints += bonus;
    this.cars = this.cars.filter((c) => c !== car);
    bus.emit('car:destroyed', {
      carId: car.id,
      slot: car.slot ?? null,
      name: car.name,
      tier: car.tier,
      rareKind: car.rareKind,
      carsDestroyed: this.state.carsDestroyed,
      bonusSkillPoints: bonus,
    });
    advanceTutorial(this.state);
    // 무한 입고: 완파된 자리(slot)에 새 차가 계속 들어온다
    this.spawnCar(null, new Date(), { slot: car.slot ?? null });
  }

  /**
   * FP 노가다 모드: 부품이 차에서 떨어져 바닥에 물리로 떨어진다.
   * 창고에 바로 들어가지 않는다 — 주워서 저울(판매)이나 창고로
   * 직접 운반해야 한다. 완파 시 car:destroyed/car:spawned는 동일하게 뜬다.
   * @returns 떨어진 부품 정보 또는 null
   */
  detachPartPhysical(partId, { carId = null, weightKg = null } = {}) {
    const car = carId != null
      ? this.cars.find((c) => c.id === carId)
      : this.currentCar;
    if (!car) return null;
    const part = car.parts.find((p) => p.partId === partId && !p.detached);
    if (!part) return null;
    part.detached = true;
    part.hp = 0;
    // 절단으로 일부만 떨어진 경우 실제 떨어진 무게만 인정한다
    const actualWeightKg = weightKg != null
      ? Math.max(0.1, Math.round(weightKg * 10) / 10)
      : part.weightKg;
    bus.emit('part:detached-physical', {
      carId: car.id,
      partId: part.partId,
      name: part.name,
      material: part.material,
      weightKg: actualWeightKg,
      rarity: part.rarity,
    });
    advanceTutorial(this.state);
    if (isCarDestroyed(car)) this.#onCarDestroyed(car);
    this.save();
    return { ...part, weightKg: actualWeightKg, carId: car.id };
  }

  /** 저울 판매: 운반해 온 부품 하나를 무게×오늘 시세로 판다. */
  sellPart({ material, weightKg }, date = new Date()) {
    const earned = Math.floor(
      weightKg * pricePerKg(this.state.seed, material, date) * this.stats().priceMultiplier,
    );
    this.state.money += earned;
    this.#earn(earned, 'sell-part');
    advanceTutorial(this.state);
    this.save();
    return { earned, soldKg: weightKg };
  }

  /** 창고 보관: 운반해 온 부품 하나를 창고에 넣는다 (초과분은 반환). */
  storePart({ material, weightKg }) {
    const result = storeScrap(this.state, material, weightKg);
    bus.emit('scrap:changed', {
      inventory: { ...this.state.inventory },
      usedKg: warehouseUsedKg(this.state),
      capacityKg: this.state.warehouseCapacityKg,
      ...result,
    });
    advanceTutorial(this.state);
    this.save();
    return result;
  }

  /** 부품 하나의 오늘 예상 판매가 (저울 안내 표시용). */
  partValue({ material, weightKg }, date = new Date()) {
    return Math.floor(
      weightKg * pricePerKg(this.state.seed, material, date) * this.stats().priceMultiplier,
    );
  }

  /**
   * Hit a part on the current car with the current tool.
   * On detach, scrap flows through onPartDetached like the scene path.
   */
  hitPart(partId, screenPos = null) {
    if (!this.currentCar) this.spawnCar();
    const result = hitCarPart(this.currentCar, partId, this.stats().power);
    if (!result.ok) return result;
    if (result.detached) {
      result.part.detached = false;
      const stored = this.onPartDetached({
        partId,
        material: result.part.material,
        weightKg: result.part.weightKg,
        rarity: result.part.rarity,
        screenPos,
      });
      return { ...result, detached: true, ...stored };
    }
    bus.emit('part:hit', { partId, hp: result.part.hp, maxHp: result.part.maxHp });
    return result;
  }

  /** Market rows for the sell panel. */
  market(date = new Date()) {
    const mult = this.stats().priceMultiplier;
    return MATERIAL_IDS.map((id) => ({
      id,
      name: MATERIALS[id].name,
      rare: !!MATERIALS[id].rare,
      kg: this.state.inventory[id] ?? 0,
      basePrice: MATERIALS[id].basePrice,
      multiplier: dailyMultiplier(this.state.seed, id, date),
      pricePerKg: pricePerKg(this.state.seed, id, date) * mult,
    }));
  }

  sellMaterial(materialId, date = new Date()) {
    const { earned, soldKg } = sellScrap(this.state, {
      materialId,
      priceMultiplier: this.stats().priceMultiplier,
      date,
    });
    this.#earn(earned, 'sell');
    advanceTutorial(this.state);
    this.save();
    return { earned, soldKg };
  }

  sellAll(date = new Date()) {
    const { earned, soldKg } = sellScrap(this.state, {
      priceMultiplier: this.stats().priceMultiplier,
      date,
    });
    this.#earn(earned, 'sell');
    advanceTutorial(this.state);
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
    advanceTutorial(this.state);
    this.save();
    return { ok: true, tool };
  }

  setTool(toolId) {
    this.state.toolId = toolId;
    bus.emit('tool:changed', { toolId });
  }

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
   * Prestige ('고철왕'): debt/progress reset, permanent multiplier grows,
   * and the factory sector unlocks from the first prestige on.
   */
  prestige() {
    if (!this.canPrestige()) return { ok: false, reason: 'debt-remaining' };
    const count = this.state.prestigeCount + 1;
    const seed = this.state.seed;
    const unlockedSectors = [...(this.state.unlockedSectors ?? [])];
    if (!unlockedSectors.includes('factory')) unlockedSectors.push('factory');
    this.state = createState(seed);
    this.state.prestigeCount = count;
    this.state.unlockedSectors = unlockedSectors;
    this.totalEarned = 0;
    this.currentCar = null;
    this.cars = [];
    bus.emit('prestige', { count, unlockedSectors });
    this.spawnCar();
    this.save();
    return { ok: true, count, unlockedSectors };
  }

  /**
   * Spawn the next car. Without an explicit tier, spawns the highest
   * unlocked tier, with a rare-car roll during spike events.
   */
  spawnCar(tier = null, date = new Date(), { slot = null } = {}) {
    this.state.carSpawnIndex = (this.state.carSpawnIndex ?? 0) + 1;
    let car;
    let rare = false;
    if (tier === null) {
      const rolled = rollRareCar({
        seed: this.state.seed,
        spawnIndex: this.state.carSpawnIndex,
        date,
        rarityBonus: this.stats().rarityBonus,
      });
      if (rolled) {
        car = buildCar(rolled, { rareKind: rolled.kind });
        rare = true;
      }
    }
    if (!car) car = buildCar(tierDef(tier ?? unlockedTier(this.state)));
    this.carSeq += 1;
    car.id = this.carSeq;
    car.slot = slot;
    this.cars.push(car);
    this.currentCar = car;
    bus.emit('car:spawned', { ...car, rare });
    return car;
  }

  carProgress() {
    if (!this.currentCar) return null;
    const total = this.currentCar.parts.length;
    const remaining = carRemaining(this.currentCar);
    return { total, remaining, destroyed: total - remaining };
  }

  /** Automation tick (call once per second from the UI loop). */
  tick(dtSeconds = 1, date = new Date()) {
    const result = tickAutomation(this.state, this.stats(), dtSeconds, date);
    if (result.earned > 0) this.#earn(result.earned, 'automation');
    if (result.producedKg > 0) {
      bus.emit('scrap:changed', {
        inventory: { ...this.state.inventory },
        usedKg: warehouseUsedKg(this.state),
        capacityKg: this.state.warehouseCapacityKg,
      });
      this.save();
    }
    return result;
  }

  /** Offline earnings on load; returns the credited summary. */
  applyOffline(now = Date.now(), date = new Date()) {
    const result = applyOfflineEarnings(this.state, this.stats(), now, date);
    if (result.earned > 0) this.#earn(result.earned, 'offline');
    this.save();
    return result;
  }

  npc(date = new Date()) {
    return npcMessage(this.state, date);
  }

  // --- skill map passthroughs for the UI ---
  skillNodes(maxRing = 6) {
    return listNodes(this.state.seed, maxRing).map((node) => ({
      ...node,
      unlocked: node.id === 'core' || this.state.unlockedNodes.includes(node.id),
      visible: isVisible(this.state, node.id),
      purchasable: canPurchase(this.state, node.id).ok,
      adjacent: neighborsOf(node.id).some(
        (n) => n === 'core' || this.state.unlockedNodes.includes(n),
      ),
      isLastUnlocked:
        this.state.unlockedNodes[this.state.unlockedNodes.length - 1] === node.id,
    }));
  }

  buyNode(id) {
    const result = purchaseNode(this.state, id);
    if (result.ok) {
      advanceTutorial(this.state);
      this.save();
    }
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

  get nextToolDef() {
    return nextTool(this.state);
  }
}
