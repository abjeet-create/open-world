import assert from 'node:assert/strict';
import test from 'node:test';
import { getTerrainHeight, getDistrictName } from '../world/noise';
import { buildRoadDefs } from '../world/roads';
import {
  evaluateRampLaunch,
  evaluateSpeedTrap,
  SPEED_TRAPS,
  STUNT_RAMPS,
} from './openWorldActivities';

test('stunt jump ramps launch fast vehicles and ignore slow rollers', () => {
  const ramp = STUNT_RAMPS[0];
  const slow = evaluateRampLaunch(ramp.x, ramp.z, 6, ramp);
  assert.equal(slow.launched, false);

  const fast = evaluateRampLaunch(ramp.x, ramp.z, 38, ramp);
  assert.equal(fast.launched, true);
  assert.ok(fast.launchVy > 20);
  assert.ok(fast.reward >= ramp.reward);
});

test('speed traps reward vehicles exceeding target KM/H', () => {
  const trap = SPEED_TRAPS[0];
  const under = evaluateSpeedTrap(trap.x, trap.z, trap.targetKmh - 10, trap);
  assert.equal(under.triggered, false);

  const over = evaluateSpeedTrap(trap.x, trap.z, trap.targetKmh + 40, trap);
  assert.equal(over.triggered, true);
  assert.ok(over.reward > trap.baseReward);
});

test('expanded 3.6km continent exposes outer districts, islands, raceway, lake, and Grand Expressway', () => {
  assert.equal(getDistrictName(680, 420), 'Solstice Raceway');
  assert.equal(getDistrictName(420, 860), 'Port Verde');
  assert.equal(getDistrictName(-180, -680), 'Alpine Ski Village');
  assert.equal(getDistrictName(-680, -520), 'Timberline Village');
  assert.equal(getDistrictName(780, -240), 'Canyon Springs');
  assert.equal(getDistrictName(-740, 680), 'Sunset Island');

  assert.ok(getTerrainHeight(-680, -180) < 0, 'Emerald Crater Lake should lie below water level');
  assert.ok(getTerrainHeight(-740, 680) > 2, 'Sunset Island should rise above sea level');
  assert.ok(getTerrainHeight(80, 1080) > 2, 'Crescent Atoll should rise above sea level');

  const roads = buildRoadDefs();
  const expressway = roads.find((r) => r.id === 'grand_expressway');
  const speedway = roads.find((r) => r.id === 'raceway_oval');
  assert.ok(expressway && expressway.closed, 'Grand Coastal Expressway must form a closed loop');
  assert.ok(speedway && speedway.closed, 'Solstice Speedway must form a closed circuit');
  assert.ok(expressway.curve.getLength() > 4500, `Grand Expressway should span >4.5km, got ${expressway.curve.getLength()}`);
});
