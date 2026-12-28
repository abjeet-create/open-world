import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PerlinNoise2D,
  getTerrainHeight,
  getTerrainNormal,
  getBiome,
  getDistrictName,
} from './noise';
import { samplePoissonDisk } from './poisson';
import { buildRoadDefs, queryDistanceToRoads } from './roads';

test('PerlinNoise2D is deterministic and stays bounded', () => {
  const n1 = new PerlinNoise2D(42);
  const n2 = new PerlinNoise2D(42);
  assert.equal(n1.noise(12.34, 56.78), n2.noise(12.34, 56.78));
  for (let i = 0; i < 50; i++) {
    const val = n1.fbm(i * 0.37, i * 0.19, 4);
    assert.ok(val >= -1.2 && val <= 1.2, `Expected bounded fbm, got ${val}`);
  }
});

test('Terrain heightfield produces ocean, downtown plateau, airfield, and alpine peaks', () => {
  const cityY = getTerrainHeight(0, -40);
  const airY = getTerrainHeight(260, 66);
  const peakY = getTerrainHeight(-35, -265);
  const oceanY = getTerrainHeight(-340, 340);

  assert.ok(Math.abs(cityY - 4.5) < 0.8, `Downtown should be flattened near 4.5m, got ${cityY}`);
  assert.ok(Math.abs(airY - 9.5) < 0.8, `Airfield should be flattened near 9.5m, got ${airY}`);
  assert.ok(peakY > 35, `Alpine ridge should rise high, got ${peakY}`);
  assert.ok(oceanY < -1, `Open ocean should lie below sea level, got ${oceanY}`);
  assert.equal(getDistrictName(0, 0), 'Downtown Solstice');
  assert.equal(getDistrictName(260, 66), 'Mesa Airfield');
  assert.equal(getBiome(-340, 340), 'ocean');
});

test('Terrain normal is unit-length', () => {
  const [nx, ny, nz] = getTerrainNormal(45, -180);
  const len = Math.hypot(nx, ny, nz);
  assert.ok(Math.abs(len - 1) < 0.001, `Normal must be normalized, got len=${len}`);
  assert.ok(ny > 0, 'Terrain normal must point upward');
});

test('Poisson Disk Sampling enforces minimum spacing invariant', () => {
  const minDist = 8;
  const pts = samplePoissonDisk(0, 0, 96, 96, minDist, 12345);
  assert.ok(pts.length > 20, `Expected substantial samples, got ${pts.length}`);
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const d = Math.hypot(pts[i].x - pts[j].x, pts[i].z - pts[j].z);
      assert.ok(d >= minDist - 1e-4, `Poisson violation: ${d} < ${minDist}`);
    }
  }
});

test('Spline road network builds loop highway, mountain pass, and railway', () => {
  const roads = buildRoadDefs();
  assert.ok(roads.length >= 6);
  const rail = roads.find((r) => r.isRail);
  assert.ok(rail, 'Railway spline must exist');
  assert.ok(rail.closed, 'Railway spline must form a closed loop');

  const nearCity = queryDistanceToRoads(roads, 0, 38);
  assert.ok(nearCity.dist < 4, `Spawn avenue should be right on a spline road, got ${nearCity.dist}`);
});
