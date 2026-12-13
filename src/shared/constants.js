/**
 * Shared game constants. Both src/game (뮤즈) and src/scene (찰떡) import
 * from here so part/material/tool ids never drift apart.
 */

/** Scrap materials. basePrice = KRW per kg before the daily multiplier. */
export const MATERIALS = {
  iron:     { id: 'iron',     name: '철',       basePrice: 300 },
  copper:   { id: 'copper',   name: '구리',     basePrice: 9000 },
  aluminum: { id: 'aluminum', name: '알루미늄', basePrice: 2000 },
  catalyst: { id: 'catalyst', name: '촉매',     basePrice: 120000 },
};

export const MATERIAL_IDS = Object.keys(MATERIALS);

/** Tool evolution. power gates which parts can be detached and how fast. */
export const TOOLS = [
  { id: 'tweezers',    name: '핀셋',     power: 1,  cost: 0 },
  { id: 'wrench',      name: '렌치',     power: 3,  cost: 50000 },
  { id: 'grinder',     name: '그라인더', power: 8,  cost: 400000 },
  { id: 'hydraulic',   name: '유압가위', power: 20, cost: 3000000 },
  { id: 'crane',       name: '크레인',   power: 50, cost: 20000000 },
  { id: 'shredder',    name: '파쇄기',   power: 150, cost: 120000000 },
];

/**
 * MVP car parts (경차, tier 0). weightKg is the scrap yield when detached.
 * requiredPower is compared against the current tool power.
 */
export const PARTS = [
  { id: 'bolt-set',    name: '볼트 세트',   material: 'iron',     weightKg: 0.4,  requiredPower: 1, rarity: 'common' },
  { id: 'wiring',      name: '배선 뭉치',   material: 'copper',   weightKg: 0.8,  requiredPower: 1, rarity: 'common' },
  { id: 'battery',     name: '배터리',      material: 'iron',     weightKg: 9,    requiredPower: 1, rarity: 'common' },
  { id: 'radiator',    name: '라디에이터',  material: 'aluminum', weightKg: 4,    requiredPower: 3, rarity: 'common' },
  { id: 'alternator',  name: '알터네이터',  material: 'copper',   weightKg: 5,    requiredPower: 3, rarity: 'uncommon' },
  { id: 'door',        name: '문짝',        material: 'iron',     weightKg: 14,   requiredPower: 3, rarity: 'common' },
  { id: 'hood',        name: '보닛',        material: 'iron',     weightKg: 11,   requiredPower: 3, rarity: 'common' },
  { id: 'bumper',      name: '범퍼',        material: 'aluminum', weightKg: 6,    requiredPower: 3, rarity: 'common' },
  { id: 'wheel-set',   name: '휠 세트',     material: 'aluminum', weightKg: 16,   requiredPower: 8, rarity: 'uncommon' },
  { id: 'exhaust',     name: '배기 파이프', material: 'iron',     weightKg: 8,    requiredPower: 8, rarity: 'common' },
  { id: 'catalytic',   name: '촉매 변환기', material: 'catalyst', weightKg: 0.6,  requiredPower: 8, rarity: 'rare' },
  { id: 'engine-block',name: '엔진 블록',   material: 'iron',     weightKg: 85,   requiredPower: 20, rarity: 'uncommon' },
];

export const PART_BY_ID = Object.fromEntries(PARTS.map((p) => [p.id, p]));

/** Car tiers the scene can spawn. MVP ships tier 0 only. */
export const CAR_TIERS = [
  { tier: 0, name: '경차', partIds: PARTS.map((p) => p.id) },
  { tier: 1, name: '세단', partIds: PARTS.map((p) => p.id) },
  { tier: 2, name: '트럭', partIds: PARTS.map((p) => p.id) },
  { tier: 3, name: '버스', partIds: PARTS.map((p) => p.id) },
  { tier: 4, name: '탱크', partIds: PARTS.map((p) => p.id) },
];

/** Skill map sectors, one per radial direction. */
export const SECTORS = [
  { id: 'destruction', name: '파괴',   stat: 'powerBonus',      angle: -Math.PI / 2 },
  { id: 'market',      name: '시세',   stat: 'priceBonus',      angle: 0 },
  { id: 'automation',  name: '자동화', stat: 'autoRate',        angle: Math.PI / 2 },
  { id: 'rarity',      name: '희귀',   stat: 'rarityBonus',     angle: Math.PI },
];

export const DEBT_TOTAL = 100_000_000; // 왕고철 영감님 빚 1억
export const STARTING_WAREHOUSE_KG = 100;
