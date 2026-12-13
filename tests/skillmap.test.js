import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  canPurchase,
  generateNode,
  isVisible,
  listNodes,
  neighborsOf,
  purchaseNode,
  respecFeeRate,
  respecLastNode,
  totalNodeEffects,
} from '../src/game/skillmap.js';
import { createState } from '../src/game/state.js';

test('node generation is deterministic for a given seed', () => {
  const a = generateNode(123, 's0r3i2');
  const b = generateNode(123, 's0r3i2');
  assert.deepEqual(a, b);
  const c = generateNode(456, 's0r3i2');
  assert.notDeepEqual(a.effects, c.effects);
});

test('invalid node ids are rejected', () => {
  assert.equal(generateNode(1, 'nope'), null);
  assert.equal(generateNode(1, 's9r1i0'), null);
  assert.equal(generateNode(1, 'b0r3'), null); // bridges only on even rings
  assert.ok(generateNode(1, 'b0r2'));
});

test('map grows without bound: ring 50 nodes generate on demand', () => {
  const node = generateNode(1, 's2r50i10');
  assert.ok(node);
  assert.ok(node.cost > generateNode(1, 's2r5i1').cost);
  const listed = listNodes(1, 3);
  assert.ok(listed.length > 40);
});

test('purchase requires adjacency and points', () => {
  const state = createState(1);
  state.skillPoints = 10;
  // Ring 3 node is not adjacent to core.
  assert.equal(canPurchase(state, 's0r3i0').reason, 'not-adjacent');
  // Ring 1 node is adjacent to core.
  const bought = purchaseNode(state, 's0r1i0');
  assert.equal(bought.ok, true);
  assert.equal(state.skillPoints, 9);
  assert.equal(purchaseNode(state, 's0r1i0').reason, 'already-unlocked');
  const broke = createState(1);
  assert.equal(canPurchase(broke, 's0r1i0').reason, 'not-enough-points');
});

test('fog hides far nodes until the frontier reaches them', () => {
  const state = createState(1);
  assert.equal(isVisible(state, 's0r1i0'), true);
  assert.equal(isVisible(state, 's0r5i0'), false);
  state.skillPoints = 100;
  purchaseNode(state, 's0r1i1');
  const frontier = neighborsOf('s0r1i1');
  for (const id of frontier) assert.equal(isVisible(state, id), true);
});

test('bridge nodes grant fusion effects from both sectors', () => {
  const bridge = generateNode(1, 'b0r2');
  const stats = Object.keys(bridge.effects);
  assert.equal(stats.length, 2);
});

test('respec refunds only the last node with a rising fee', () => {
  const state = createState(1);
  state.skillPoints = 10;
  purchaseNode(state, 's0r1i0'); // cost 1
  purchaseNode(state, 's0r1i1'); // cost 1
  assert.equal(state.skillPoints, 8);
  assert.equal(respecFeeRate(state), 0.3);
  const first = respecLastNode(state);
  assert.equal(first.ok, true);
  assert.equal(first.id, 's0r1i1');
  assert.ok(Math.abs(first.refund - 0.7) < 1e-9);
  assert.ok(respecFeeRate(state) > 0.3);
  const second = respecLastNode(state);
  assert.equal(second.id, 's0r1i0');
  assert.equal(respecLastNode(state).ok, false);
});

test('total node effects sum unlocked nodes', () => {
  const state = createState(1);
  state.skillPoints = 10;
  purchaseNode(state, 's0r1i0'); // destruction sector -> powerBonus
  const effects = totalNodeEffects(state);
  assert.ok(effects.powerBonus > 0);
});
