import { SECTORS } from '../shared/constants.js';
import { rngFor } from './rng.js';

/**
 * Infinite procedural skill map.
 *
 * Layout: radial 4 sectors (파괴/시세/자동화/희귀) growing ring by ring,
 * with hex-style cross-bridges between adjacent sectors on even rings
 * (fusion synergy nodes). Nodes are generated deterministically from
 * (seed, nodeId), so the map is endless without storing it.
 *
 * Node ids:
 *   core                  - center, always unlocked
 *   s{sector}r{ring}i{i}  - sector node
 *   b{sector}r{ring}      - bridge between sector and sector+1 (mod 4)
 */

export const CORE_ID = 'core';

const EFFECT_PER_RING = {
  powerBonus: 1,
  priceBonus: 0.03,
  autoRate: 0.1,
  rarityBonus: 0.01,
};

export function nodesInRing(ring) {
  return 3 + ring;
}

export function parseNodeId(id) {
  if (id === CORE_ID) return { kind: 'core' };
  let m = /^s(\d+)r(\d+)i(\d+)$/.exec(id);
  if (m) return { kind: 'sector', sector: +m[1], ring: +m[2], index: +m[3] };
  m = /^b(\d+)r(\d+)$/.exec(id);
  if (m) return { kind: 'bridge', sector: +m[1], ring: +m[2] };
  return null;
}

function nodeCost(parsed) {
  if (parsed.kind === 'core') return 0;
  const base = Math.ceil(Math.pow(1.6, parsed.ring - 1));
  return parsed.kind === 'bridge' ? base * 2 : base;
}

function nodeEffectsFor(seed, id, parsed) {
  if (parsed.kind === 'core') return {};
  const jitter = 0.8 + rngFor(`${seed}:node:${id}`)() * 0.4; // 0.8~1.2
  const effects = {};
  const add = (stat, ring, scale = 1) => {
    effects[stat] = (effects[stat] ?? 0) + EFFECT_PER_RING[stat] * ring * jitter * scale;
  };
  if (parsed.kind === 'sector') {
    add(SECTORS[parsed.sector].stat, parsed.ring);
  } else {
    // Fusion node: half-strength of both neighbouring sectors.
    add(SECTORS[parsed.sector].stat, parsed.ring, 0.5);
    add(SECTORS[(parsed.sector + 1) % 4].stat, parsed.ring, 0.5);
  }
  return effects;
}

function nodePosition(parsed) {
  if (parsed.kind === 'core') return { x: 0, y: 0 };
  const radius = parsed.ring * 10;
  if (parsed.kind === 'bridge') {
    const a = SECTORS[parsed.sector].angle + Math.PI / 4;
    return { x: Math.cos(a) * radius, y: Math.sin(a) * radius };
  }
  const count = nodesInRing(parsed.ring);
  const spread = Math.PI / 2.4; // sector wedge width
  const t = count === 1 ? 0.5 : parsed.index / (count - 1);
  const a = SECTORS[parsed.sector].angle - spread / 2 + spread * t;
  return { x: Math.cos(a) * radius, y: Math.sin(a) * radius };
}

/** Generate one node deterministically. Returns null for invalid ids. */
export function generateNode(seed, id) {
  const parsed = parseNodeId(id);
  if (!parsed) return null;
  if (parsed.kind === 'sector') {
    if (parsed.sector > 3 || parsed.ring < 1 || parsed.index >= nodesInRing(parsed.ring)) return null;
  }
  if (parsed.kind === 'bridge') {
    if (parsed.sector > 3 || parsed.ring < 2 || parsed.ring % 2 !== 0) return null;
  }
  return {
    id,
    ...parsed,
    cost: nodeCost(parsed),
    effects: nodeEffectsFor(seed, id, parsed),
    position: nodePosition(parsed),
  };
}

/** All nodes with ring <= maxRing (for UI rendering; fog applied separately). */
export function listNodes(seed, maxRing) {
  const nodes = [generateNode(seed, CORE_ID)];
  for (let ring = 1; ring <= maxRing; ring++) {
    for (let sector = 0; sector < 4; sector++) {
      for (let i = 0; i < nodesInRing(ring); i++) {
        nodes.push(generateNode(seed, `s${sector}r${ring}i${i}`));
      }
      if (ring % 2 === 0) nodes.push(generateNode(seed, `b${sector}r${ring}`));
    }
  }
  return nodes;
}

/** Neighbour ids used for purchase adjacency and fog reveal. */
export function neighborsOf(id) {
  const parsed = parseNodeId(id);
  if (!parsed || parsed.kind === 'core') {
    return [0, 1, 2, 3].flatMap((s) =>
      Array.from({ length: nodesInRing(1) }, (_, i) => `s${s}r1i${i}`),
    );
  }
  const out = new Set();
  if (parsed.kind === 'sector') {
    const { sector, ring, index } = parsed;
    if (ring === 1) out.add(CORE_ID);
    // Same ring, adjacent index (wraps within the wedge).
    const count = nodesInRing(ring);
    out.add(`s${sector}r${ring}i${(index + 1) % count}`);
    out.add(`s${sector}r${ring}i${(index - 1 + count) % count}`);
    // Inner ring: nearest index by proportion.
    if (ring > 1) {
      const inner = Math.round((index / (count - 1)) * (nodesInRing(ring - 1) - 1));
      out.add(`s${sector}r${ring - 1}i${inner}`);
    }
    // Outer ring.
    const outer = Math.round((index / (count - 1)) * (nodesInRing(ring + 1) - 1));
    out.add(`s${sector}r${ring + 1}i${outer}`);
    // Bridges touching this sector at this ring.
    if (ring % 2 === 0) {
      out.add(`b${sector}r${ring}`);
      out.add(`b${(sector + 3) % 4}r${ring}`);
    }
  } else {
    const { sector, ring } = parsed;
    const count = nodesInRing(ring);
    out.add(`s${sector}r${ring}i${count - 1}`); // edge of left sector
    out.add(`s${(sector + 1) % 4}r${ring}i0`); // edge of right sector
    if (ring > 2) out.add(`b${sector}r${ring - 2}`);
    out.add(`b${sector}r${ring + 2}`);
  }
  out.delete(id);
  return [...out];
}

function isUnlocked(state, id) {
  return id === CORE_ID || state.unlockedNodes.includes(id);
}

/**
 * Fog of war: a node is visible when unlocked, next to an unlocked node,
 * or in ring 1. Everything else stays hidden until the frontier reaches it.
 */
export function isVisible(state, id) {
  if (isUnlocked(state, id)) return true;
  const parsed = parseNodeId(id);
  if (parsed?.kind === 'sector' && parsed.ring === 1) return true;
  return neighborsOf(id).some((n) => isUnlocked(state, n));
}

export function canPurchase(state, id) {
  const node = generateNode(state.seed, id);
  if (!node || id === CORE_ID) return { ok: false, reason: 'invalid-node' };
  if (isUnlocked(state, id)) return { ok: false, reason: 'already-unlocked' };
  if (state.skillPoints < node.cost) return { ok: false, reason: 'not-enough-points' };
  if (!neighborsOf(id).some((n) => isUnlocked(state, n))) {
    return { ok: false, reason: 'not-adjacent' };
  }
  return { ok: true, node };
}

export function purchaseNode(state, id) {
  const check = canPurchase(state, id);
  if (!check.ok) return check;
  state.skillPoints -= check.node.cost;
  state.unlockedNodes.push(id);
  return { ok: true, node: check.node };
}

/**
 * Respec: only the most recently purchased node can be refunded,
 * 왕고철 takes a fee starting at 30% and rising with each respec.
 */
export function respecFeeRate(state) {
  return Math.min(0.9, 0.3 + state.respecCount * 0.05);
}

export function respecLastNode(state) {
  const id = state.unlockedNodes[state.unlockedNodes.length - 1];
  if (!id) return { ok: false, reason: 'nothing-to-respec' };
  const node = generateNode(state.seed, id);
  const feeRate = respecFeeRate(state);
  const refund = node.cost * (1 - feeRate);
  state.unlockedNodes.pop();
  state.skillPoints += refund;
  state.respecCount += 1;
  return { ok: true, id, refund, feeRate };
}

/** Sum of effects from all unlocked nodes. */
export function totalNodeEffects(state) {
  const totals = {};
  for (const id of state.unlockedNodes) {
    const node = generateNode(state.seed, id);
    if (!node) continue;
    for (const [stat, value] of Object.entries(node.effects)) {
      totals[stat] = (totals[stat] ?? 0) + value;
    }
  }
  return totals;
}
