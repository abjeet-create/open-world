import test from 'node:test';
import assert from 'node:assert/strict';
import { solveTwoBoneIK } from './ik';
import {
  createInitialSave,
  applyPropertyPurchase,
  applyVehiclePurchase,
  calculatePassiveIncomePerSec,
  serializeSave,
  deserializeSave,
} from './economy';

test('Two-bone IK solver produces finite angles and preserves reachable distance', () => {
  const upper = 0.46;
  const lower = 0.46;
  const res = solveTwoBoneIK(0.18, 0.72, upper, lower);
  assert.ok(Number.isFinite(res.hipAngle));
  assert.ok(Number.isFinite(res.kneeAngle));
  assert.ok(res.kneeAngle <= 0, 'Knee should bend backward (negative flexion)');
  assert.ok(res.reachableDist <= upper + lower);

  // Over-extended target clamps gracefully without NaN
  const clamped = solveTwoBoneIK(0.5, 1.8, upper, lower);
  assert.ok(Number.isFinite(clamped.hipAngle));
  assert.ok(Number.isFinite(clamped.kneeAngle));
  assert.ok(clamped.reachableDist <= upper + lower);
});

test('Economy property purchase, passive income, and save roundtrip', () => {
  let save = createInitialSave();
  assert.equal(save.cash, 25000);

  save = applyPropertyPurchase(save, 'beach_villa'); // $15,000
  assert.equal(save.cash, 10000);
  assert.ok(save.ownedProperties.includes('beach_villa'));
  assert.ok(calculatePassiveIncomePerSec(save.ownedProperties) > 0);

  // Insufficient funds guard
  const unchanged = applyPropertyPurchase(save, 'downtown_loft'); // $35,000
  assert.equal(unchanged.cash, 10000);
  assert.ok(!unchanged.ownedProperties.includes('downtown_loft'));

  // Vehicle purchase check
  const withSuv = applyVehiclePurchase({ ...save, cash: 25000 }, 'terra_4x4');
  assert.ok(withSuv.ownedVehicles.includes('terra_4x4'));
  assert.equal(withSuv.cash, 7000);

  // Save serialization roundtrip
  const json = serializeSave(withSuv);
  const restored = deserializeSave(json);
  assert.ok(restored);
  assert.equal(restored.cash, withSuv.cash);
  assert.deepEqual(restored.ownedProperties, withSuv.ownedProperties);
  assert.deepEqual(restored.ownedVehicles, withSuv.ownedVehicles);
});
