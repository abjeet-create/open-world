import assert from 'node:assert/strict';
import test from 'node:test';
import { MISSIONS } from '../world/types';
import {
  computeRooftopMedal,
  computeRooftopPayout,
  DOWNTOWN_HELIPADS,
  evaluateAerialWaypoint,
  PRECISION_TOUCHDOWN_BONUS,
  ROOFTOP_BASE_REWARD,
} from './rooftopChallenge';

test('aerial sky-gate ring requires aircraft and altitude alignment', () => {
  const streetLevel = evaluateAerialWaypoint({
    px: -34,
    py: 5,
    pz: -34,
    vy: 0,
    speedMs: 12,
    wx: -34,
    wy: 62,
    wz: -34,
    kind: 'ring',
    inAircraft: true,
  });
  assert.equal(streetLevel.reached, false);

  const onFootAtAlt = evaluateAerialWaypoint({
    px: -34,
    py: 62,
    pz: -34,
    vy: -4,
    speedMs: 4,
    wx: -34,
    wy: 62,
    wz: -34,
    kind: 'ring',
    inAircraft: false,
  });
  assert.equal(onFootAtAlt.reached, false);

  const throughGate = evaluateAerialWaypoint({
    px: -30,
    py: 64,
    pz: -32,
    vy: 2,
    speedMs: 28,
    wx: -34,
    wy: 62,
    wz: -34,
    kind: 'ring',
    inAircraft: true,
  });
  assert.equal(throughGate.reached, true);
  assert.equal(throughGate.precisionLanding, false);
});

test('rooftop pad distinguishes fast fly-through from precision low-speed touchdown', () => {
  const fastPass = evaluateAerialWaypoint({
    px: -34,
    py: 37,
    pz: 4,
    vy: -1.5,
    speedMs: 24,
    wx: -34,
    wy: 36.3,
    wz: 4,
    kind: 'pad',
    inAircraft: true,
  });
  assert.equal(fastPass.reached, true);
  assert.equal(fastPass.precisionLanding, false);

  const gentleTouchdown = evaluateAerialWaypoint({
    px: -33,
    py: 36.5,
    pz: 4.5,
    vy: -1.2,
    speedMs: 3.1,
    wx: -34,
    wy: 36.3,
    wz: 4,
    kind: 'pad',
    inAircraft: true,
  });
  assert.equal(gentleTouchdown.reached, true);
  assert.equal(gentleTouchdown.precisionLanding, true);

  const tooHigh = evaluateAerialWaypoint({
    px: -34,
    py: 50,
    pz: 4,
    vy: 0,
    speedMs: 0,
    wx: -34,
    wy: 36.3,
    wz: 4,
    kind: 'pad',
    inAircraft: true,
  });
  assert.equal(tooHigh.reached, false);
});

test('medal grading and payout scale properly with time and precision touchdowns', () => {
  assert.equal(computeRooftopMedal(52, 4), 'gold');
  assert.equal(computeRooftopMedal(65, 2), 'silver');
  assert.equal(computeRooftopMedal(95, 0), 'bronze');
  assert.equal(computeRooftopMedal(125, 4), 'none');

  assert.equal(
    computeRooftopPayout(ROOFTOP_BASE_REWARD, 4, 'gold'),
    ROOFTOP_BASE_REWARD + 4 * PRECISION_TOUCHDOWN_BONUS + 6000
  );
  assert.equal(
    computeRooftopPayout(ROOFTOP_BASE_REWARD, 2, 'silver'),
    ROOFTOP_BASE_REWARD + 2 * PRECISION_TOUCHDOWN_BONUS + 3000
  );
});

test('all rooftop_circuit pad waypoints align directly with downtown helipad definitions', () => {
  const mission = MISSIONS.find((m) => m.id === 'rooftop_circuit');
  assert.ok(mission, 'rooftop_circuit mission must exist');
  const rooftopPads = DOWNTOWN_HELIPADS.filter((p) => !p.isGround);
  const padWaypoints = mission.waypoints.filter((wp) => wp.kind === 'pad');
  assert.equal(padWaypoints.length, rooftopPads.length);

  for (const pad of rooftopPads) {
    const match = padWaypoints.find(
      (wp) => Math.hypot(wp.x - pad.x, wp.z - pad.z) < 0.5 && wp.y !== undefined && Math.abs(wp.y - (4.5 + pad.towerHeight + 1.85)) < 0.2
    );
    assert.ok(match, `Waypoint must align with helipad ${pad.id} at (${pad.x}, ${pad.z})`);
  }
});
