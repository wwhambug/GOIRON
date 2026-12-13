/**
 * Pure UI state transforms: engine state -> display models.
 * No DOM here so formatting/derived UI state is unit-testable.
 */

export function formatWon(amount) {
  const sign = amount < 0 ? '-' : '';
  return `${sign}${Math.abs(Math.round(amount)).toLocaleString('ko-KR')}원`;
}

export function formatKg(kg) {
  return `${(Math.round(kg * 10) / 10).toLocaleString('ko-KR')}kg`;
}

export function hudModel(engine) {
  const s = engine.state;
  const stats = engine.stats();
  const usedKg = Object.values(s.inventory).reduce((a, b) => a + b, 0);
  const debtPaid = engine.debtTotal - s.debtRemaining;
  return {
    money: s.money,
    moneyText: formatWon(s.money),
    debtRemaining: s.debtRemaining,
    debtText: formatWon(s.debtRemaining),
    debtPaidPercent: Math.min(100, (debtPaid / engine.debtTotal) * 100),
    toolName: engine.tool.name,
    toolPower: stats.power,
    nextTool: engine.nextToolDef
      ? {
          name: engine.nextToolDef.name,
          cost: engine.nextToolDef.cost,
          costText: formatWon(engine.nextToolDef.cost),
          affordable: s.money >= engine.nextToolDef.cost,
        }
      : null,
    skillPoints: Math.floor(s.skillPoints),
    warehouseUsedKg: usedKg,
    warehouseCapacityKg: s.warehouseCapacityKg,
    warehousePercent: Math.min(100, (usedKg / s.warehouseCapacityKg) * 100),
    warehouseText: `${formatKg(usedKg)} / ${formatKg(s.warehouseCapacityKg)}`,
    autoRate: stats.autoRate,
    carsDestroyed: s.carsDestroyed ?? 0,
    prestigeCount: s.prestigeCount,
    canPrestige: engine.canPrestige(),
    unlockedSectors: s.unlockedSectors ?? [],
  };
}

export function marketRows(engine, date = new Date()) {
  return engine.market(date).map((row) => ({
    ...row,
    kgText: formatKg(row.kg),
    multiplierText: `×${row.multiplier.toFixed(2)}`,
    priceText: `${formatWon(row.pricePerKg)}/kg`,
    totalText: formatWon(row.kg * row.pricePerKg),
    spiking: row.multiplier >= 1.6,
    sellable: row.kg > 0,
  }));
}

export function carModel(engine) {
  const car = engine.currentCar;
  if (!car) return null;
  const progress = engine.carProgress();
  const power = engine.stats().power;
  return {
    name: car.name,
    tier: car.tier,
    rareKind: car.rareKind,
    isRare: !!car.rareKind,
    progressText: `${progress.destroyed}/${progress.total} 부품 탈거`,
    progressPercent: (progress.destroyed / progress.total) * 100,
    parts: car.parts.map((p) => ({
      ...p,
      hpPercent: (p.hp / p.maxHp) * 100,
      weightText: formatKg(p.weightKg),
      hittable: !p.detached && power >= p.requiredPower,
      tooStrong: !p.detached && power < p.requiredPower,
    })),
  };
}

const SECTOR_NAMES = ['파괴', '시세', '자동화', '희귀'];
const EFFECT_LABELS = {
  powerBonus: '파괴력',
  priceBonus: '판매가',
  autoRate: '자동화',
  rarityBonus: '희귀 확률',
};

export function nodeLabel(node) {
  if (node.kind === 'core') return '폐차장 코어';
  if (node.kind === 'bridge') {
    return `${SECTOR_NAMES[node.sector]}×${SECTOR_NAMES[(node.sector + 1) % 4]} 융합`;
  }
  return `${SECTOR_NAMES[node.sector]} ${node.ring}링`;
}

export function nodeEffectText(node) {
  const entries = Object.entries(node.effects ?? {});
  if (entries.length === 0) return '시작 지점';
  return entries
    .map(([stat, value]) => {
      const shown = stat === 'priceBonus' || stat === 'rarityBonus'
        ? `+${(value * 100).toFixed(1)}%`
        : `+${value.toFixed(2)}`;
      return `${EFFECT_LABELS[stat] ?? stat} ${shown}`;
    })
    .join(' · ');
}

export function skillmapModel(engine, maxRing = null) {
  // 무한 맵: 해금한 최대 링 + 2까지 동적으로 확장 (최소 6링)
  if (maxRing == null) {
    let unlockedMax = 0;
    for (const id of engine.state.unlockedNodes) {
      const m = /r(\d+)/.exec(id);
      if (m) unlockedMax = Math.max(unlockedMax, +m[1]);
    }
    maxRing = Math.max(6, unlockedMax + 2);
  }
  return engine.skillNodes(maxRing).map((node) => ({
    ...node,
    label: nodeLabel(node),
    effectText: nodeEffectText(node),
    state: node.unlocked
      ? 'unlocked'
      : node.purchasable
        ? 'purchasable'
        : node.adjacent
          ? 'adjacent' // 붙어 있지만 포인트 부족 — 점선 링으로 표시
          : node.visible
            ? 'visible'
            : 'fog',
  }));
}
