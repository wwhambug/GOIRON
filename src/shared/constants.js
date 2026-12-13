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
  titanium: { id: 'titanium', name: '티타늄',   basePrice: 450000, rare: true },
  platinum: { id: 'platinum', name: '백금',     basePrice: 900000, rare: true },
};

export const MATERIAL_IDS = Object.keys(MATERIALS);

/** Tool evolution. power gates which parts can be detached and how fast. */
export const TOOLS = [
  { id: 'nail-clipper', name: '손톱깎이', power: 0.35, cost: 0 },
  { id: 'tweezers',    name: '핀셋',     power: 1,  cost: 15000 },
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
  { id: 'bolt-left',   name: '왼쪽 볼트',   material: 'iron',     weightKg: 0.2,  requiredPower: 1, rarity: 'common' },
  { id: 'bolt-right',  name: '오른쪽 볼트', material: 'iron',     weightKg: 0.2,  requiredPower: 1, rarity: 'common' },
  { id: 'wiring',      name: '배선 뭉치',   material: 'copper',   weightKg: 0.8,  requiredPower: 1, rarity: 'common' },
  { id: 'battery',     name: '배터리',      material: 'iron',     weightKg: 9,    requiredPower: 1, rarity: 'common' },
  { id: 'radiator',    name: '라디에이터',  material: 'aluminum', weightKg: 4,    requiredPower: 3, rarity: 'common' },
  { id: 'alternator',  name: '알터네이터',  material: 'copper',   weightKg: 5,    requiredPower: 3, rarity: 'uncommon' },
  { id: 'door-left',   name: '왼쪽 문짝',   material: 'iron',     weightKg: 7,    requiredPower: 3, rarity: 'common' },
  { id: 'door-right',  name: '오른쪽 문짝', material: 'iron',     weightKg: 7,    requiredPower: 3, rarity: 'common' },
  { id: 'hood',        name: '보닛',        material: 'iron',     weightKg: 11,   requiredPower: 3, rarity: 'common' },
  { id: 'bumper',      name: '범퍼',        material: 'aluminum', weightKg: 6,    requiredPower: 3, rarity: 'common' },
  { id: 'wheel-left',  name: '왼쪽 앞바퀴', material: 'aluminum', weightKg: 8,    requiredPower: 8, rarity: 'uncommon' },
  { id: 'wheel-right', name: '오른쪽 앞바퀴', material: 'aluminum', weightKg: 8,  requiredPower: 8, rarity: 'uncommon' },
  { id: 'exhaust',     name: '배기 파이프', material: 'iron',     weightKg: 8,    requiredPower: 8, rarity: 'common' },
  { id: 'catalytic',   name: '촉매 변환기', material: 'catalyst', weightKg: 0.6,  requiredPower: 8, rarity: 'rare' },
  { id: 'engine-block',name: '엔진 블록',   material: 'iron',     weightKg: 85,   requiredPower: 20, rarity: 'uncommon' },
  // Higher-tier parts (세단 이상에서 등장)
  { id: 'sunroof',     name: '선루프',      material: 'aluminum', weightKg: 9,    requiredPower: 3,  rarity: 'uncommon' },
  { id: 'turbo',       name: '터보차저',    material: 'aluminum', weightKg: 7,    requiredPower: 8,  rarity: 'rare' },
  { id: 'gearbox',     name: '변속기',      material: 'iron',     weightKg: 55,   requiredPower: 8,  rarity: 'uncommon' },
  { id: 'chassis',     name: '섀시 프레임', material: 'iron',     weightKg: 180,  requiredPower: 50, rarity: 'uncommon' },
  { id: 'bus-door',    name: '버스 자동문', material: 'aluminum', weightKg: 38,   requiredPower: 20, rarity: 'uncommon' },
  { id: 'aircon-unit', name: '버스 에어컨', material: 'copper',   weightKg: 26,   requiredPower: 20, rarity: 'rare' },
  // 희귀차 전용 부품 (올드카/탱크)
  { id: 'chrome-trim', name: '크롬 장식',   material: 'platinum', weightKg: 0.5,  requiredPower: 3,  rarity: 'epic' },
  { id: 'v8-engine',   name: 'V8 엔진',     material: 'iron',     weightKg: 220,  requiredPower: 20, rarity: 'epic' },
  { id: 'armor-left',  name: '왼쪽 장갑판', material: 'titanium', weightKg: 70,   requiredPower: 50, rarity: 'epic' },
  { id: 'armor-right', name: '오른쪽 장갑판', material: 'titanium', weightKg: 70, requiredPower: 50, rarity: 'epic' },
  { id: 'cannon',      name: '주포',        material: 'titanium', weightKg: 300,  requiredPower: 150, rarity: 'epic' },
  // 차체 셸 구역 — 지정 부품만이 아니라 차의 모든 표면을 갈 수 있다
  { id: 'shell-roof',    name: '지붕',        material: 'iron',     weightKg: 22,   requiredPower: 3, rarity: 'common' },
  { id: 'shell-left',    name: '왼쪽 차체',   material: 'iron',     weightKg: 30,   requiredPower: 3, rarity: 'common' },
  { id: 'shell-right',   name: '오른쪽 차체', material: 'iron',     weightKg: 30,   requiredPower: 3, rarity: 'common' },
  { id: 'shell-front',   name: '앞 차체',     material: 'iron',     weightKg: 18,   requiredPower: 3, rarity: 'common' },
  { id: 'shell-rear',    name: '뒤 차체·트렁크', material: 'iron',  weightKg: 20,   requiredPower: 3, rarity: 'common' },
  { id: 'shell-floor',   name: '바닥·프레임', material: 'iron',     weightKg: 45,   requiredPower: 8, rarity: 'common' },
  { id: 'glass-front',   name: '앞유리',      material: 'aluminum', weightKg: 4,    requiredPower: 1, rarity: 'common' },
  { id: 'glass-rear',    name: '뒷유리',      material: 'aluminum', weightKg: 3,    requiredPower: 1, rarity: 'common' },
  { id: 'glass-left',    name: '왼쪽 유리',   material: 'aluminum', weightKg: 2,    requiredPower: 1, rarity: 'common' },
  { id: 'glass-right',   name: '오른쪽 유리', material: 'aluminum', weightKg: 2,    requiredPower: 1, rarity: 'common' },
  { id: 'wheel-rear-left',  name: '왼쪽 뒷바퀴',  material: 'aluminum', weightKg: 8, requiredPower: 8, rarity: 'common' },
  { id: 'wheel-rear-right', name: '오른쪽 뒷바퀴', material: 'aluminum', weightKg: 8, requiredPower: 8, rarity: 'common' },
  { id: 'interior',      name: '실내(시트·핸들)', material: 'iron', weightKg: 12,  requiredPower: 1, rarity: 'common' },
];

/** 모든 차에 붙는 차체 셸 구역 (전 표면 절단 가능) */
export const SHELL_PART_IDS = [
  'shell-roof', 'shell-left', 'shell-right', 'shell-front', 'shell-rear', 'shell-floor',
  'glass-front', 'glass-rear', 'glass-left', 'glass-right',
  'wheel-rear-left', 'wheel-rear-right', 'interior',
];

export const PART_BY_ID = Object.fromEntries(PARTS.map((p) => [p.id, p]));

/**
 * Car tiers the scene can spawn, 경차→버스.
 * weightScale multiplies part scrap yield, durabilityScale multiplies part
 * HP, rewardScale multiplies skill-point value of a full teardown.
 * A tier unlocks when the player owns a tool with at least requiredPower
 * AND has destroyed unlockCars cars in total.
 */
const BASE_PARTS = [
  'bolt-left', 'bolt-right', 'wiring', 'battery', 'radiator', 'alternator',
  'door-left', 'door-right', 'hood', 'bumper',
  'wheel-left', 'wheel-right', 'exhaust', 'catalytic', 'engine-block',
];
export const CAR_TIERS = [
  { tier: 0, name: '경차', requiredPower: 1,  unlockCars: 0,  weightScale: 1,   durabilityScale: 1,   rewardScale: 1,
    partIds: BASE_PARTS },
  { tier: 1, name: '세단', requiredPower: 3,  unlockCars: 3,  weightScale: 1.6, durabilityScale: 1.8, rewardScale: 2,
    partIds: [...BASE_PARTS, 'sunroof', 'turbo'] },
  { tier: 2, name: 'SUV',  requiredPower: 8,  unlockCars: 10, weightScale: 2.4, durabilityScale: 3,   rewardScale: 4,
    partIds: [...BASE_PARTS, 'sunroof', 'turbo', 'gearbox'] },
  { tier: 3, name: '트럭', requiredPower: 20, unlockCars: 25, weightScale: 4,   durabilityScale: 5,   rewardScale: 8,
    partIds: [...BASE_PARTS, 'gearbox', 'chassis'] },
  { tier: 4, name: '버스', requiredPower: 50, unlockCars: 50, weightScale: 6.5, durabilityScale: 8,   rewardScale: 16,
    partIds: [...BASE_PARTS, 'gearbox', 'chassis', 'bus-door', 'aircon-unit'] },
];

/** Rare cars that can appear during a market spike event. */
export const RARE_CARS = [
  { kind: 'oldcar', name: '올드카', weightScale: 2, durabilityScale: 2.5, rewardScale: 20,
    partIds: [...BASE_PARTS, 'chrome-trim', 'v8-engine'] },
  { kind: 'tank', name: '탱크', weightScale: 8, durabilityScale: 12, rewardScale: 60,
    partIds: ['bolt-left', 'bolt-right', 'wiring', 'battery', 'wheel-left', 'wheel-right', 'engine-block', 'armor-left', 'armor-right', 'cannon'] },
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
