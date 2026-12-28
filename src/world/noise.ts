import { BiomeType, WATER_LEVEL } from './types';

/**
 * Deterministic seeded PRNG (Mulberry32) used across world generation,
 * Poisson scattering, city layout, and unit tests.
 */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Classic 2D Gradient Perlin Noise with permutation table seeded deterministically.
 */
export class PerlinNoise2D {
  private readonly perm: Uint8Array;
  private static readonly GRADS: ReadonlyArray<[number, number]> = [
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  constructor(seed = 1337) {
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    const rng = createRng(seed);
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = p[i];
      p[i] = p[j];
      p[j] = tmp;
    }
    this.perm = new Uint8Array(512);
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
  }

  private static fade(t: number): number {
    return t * t * t * (t * (t * 6 - 15) + 10);
  }

  private static lerp(a: number, b: number, t: number): number {
    return a + t * (b - a);
  }

  private grad(hash: number, x: number, y: number): number {
    const g = PerlinNoise2D.GRADS[hash & 7];
    return g[0] * x + g[1] * y;
  }

  /** Returns smooth Perlin noise roughly in [-1, 1]. */
  noise(x: number, y: number): number {
    const X = Math.floor(x) & 255;
    const Y = Math.floor(y) & 255;
    const xf = x - Math.floor(x);
    const yf = y - Math.floor(y);
    const u = PerlinNoise2D.fade(xf);
    const v = PerlinNoise2D.fade(yf);

    const aa = this.perm[this.perm[X] + Y];
    const ab = this.perm[this.perm[X] + Y + 1];
    const ba = this.perm[this.perm[X + 1] + Y];
    const bb = this.perm[this.perm[X + 1] + Y + 1];

    const x1 = PerlinNoise2D.lerp(this.grad(aa, xf, yf), this.grad(ba, xf - 1, yf), u);
    const x2 = PerlinNoise2D.lerp(this.grad(ab, xf, yf - 1), this.grad(bb, xf - 1, yf - 1), u);
    return PerlinNoise2D.lerp(x1, x2, v);
  }

  /** Layered fractal Brownian motion (fBM) normalized to approximately [-1, 1]. */
  fbm(x: number, y: number, octaves = 5, lacunarity = 2.02, gain = 0.5): number {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * this.noise(x * freq, y * freq);
      norm += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return norm > 0 ? sum / norm : 0;
  }

  /** Ridged multifractal noise in [0, 1] ideal for alpine mountain spines. */
  ridged(x: number, y: number, octaves = 4): number {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      const n = 1 - Math.abs(this.noise(x * freq, y * freq));
      sum += amp * n * n;
      norm += amp;
      amp *= 0.5;
      freq *= 2.08;
    }
    return norm > 0 ? sum / norm : 0;
  }
}

export const worldNoise = new PerlinNoise2D(202607);
const detailNoise = new PerlinNoise2D(88421);

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Signed land mask around the main Solstice Coast landmass,
 * plus an offshore island southwest of the harbor.
 */
function continentMask(x: number, z: number): number {
  // Multi-scale domain warp for dramatic coastline peninsulas, fjords, and coves
  const wx = x + worldNoise.fbm(x * 0.0014, z * 0.0014, 3) * 140;
  const wz = z + detailNoise.fbm(x * 0.0014 + 11.4, z * 0.0014 - 7.1, 3) * 140;

  // Vast continent spanning ~2.6 km across, opening to ocean in the far SW/S
  const rx = (wx - 70) / 1280;
  const rz = (wz + 60) / 1160;
  const mainDist = Math.sqrt(rx * rx + rz * rz);
  let mask = 1.0 - smoothstep(0.68, 1.12, mainDist);

  // Carve dramatic sweeping Solstice Bay southwest of downtown out to the open ocean
  const bayDx = (x + 250) / 290;
  const bayDz = (z - 335) / 245;
  const bay = 1.0 - smoothstep(0.32, 0.96, Math.sqrt(bayDx * bayDx + bayDz * bayDz));
  mask -= bay * 0.98;

  // Secondary south harbor lagoon between Port Verde and Westshore
  const southBayDx = (x + 160) / 220;
  const southBayDz = (z - 690) / 260;
  const southBay = 1.0 - smoothstep(0.35, 1.0, Math.sqrt(southBayDx * southBayDx + southBayDz * southBayDz));
  mask -= southBay * 0.96;

  // Small offshore Beacon Lighthouse Island
  const islandDx = (x + 255) / 72;
  const islandDz = (z - 245) / 66;
  const island = 1.0 - smoothstep(0.45, 1.05, Math.sqrt(islandDx * islandDx + islandDz * islandDz));
  mask = Math.max(mask, island * 0.88);

  // Sunset Island (large resort island southwest across the bay)
  const sunDx = (x + 740) / 178;
  const sunDz = (z - 680) / 156;
  const sunIsland = 1.0 - smoothstep(0.42, 1.02, Math.sqrt(sunDx * sunDx + sunDz * sunDz));
  mask = Math.max(mask, sunIsland * 0.94);

  // Crescent Atoll (tropical island south-southeast)
  const atollDx = (x - 80) / 138;
  const atollDz = (z - 1080) / 122;
  const atoll = 1.0 - smoothstep(0.38, 1.02, Math.sqrt(atollDx * atollDx + atollDz * atollDz));
  mask = Math.max(mask, atoll * 0.92);

  return Math.max(0, Math.min(1, mask));
}

/**
 * Flatten key engineered regions smoothly so cities, runways, speedways,
 * ports, and mountain villages sit flush without floating corners.
 */
function flatZoneBlend(x: number, z: number): { targetY: number; weight: number } {
  const zones: Array<{ cx: number; cz: number; hw: number; hd: number; feather: number; y: number; maxW?: number }> = [
    // Downtown metropolis plateau
    { cx: 0, cz: -45, hw: 108, hd: 96, feather: 58, y: 4.5 },
    // Coastal Mesa Airstrip
    { cx: 270, cz: 65, hw: 92, hd: 34, feather: 48, y: 9.5 },
    // Beach promenade apron
    { cx: -48, cz: 88, hw: 82, hd: 24, feather: 34, y: 2.8, maxW: 0.82 },
    // Solstice International Raceway
    { cx: 680, cz: 420, hw: 175, hd: 120, feather: 65, y: 7.5 },
    // Port Verde Industrial Peninsula
    { cx: 420, cz: 860, hw: 165, hd: 115, feather: 60, y: 3.8 },
    // Canyon Springs desert town
    { cx: 780, cz: -240, hw: 105, hd: 82, feather: 52, y: 18.0 },
    // Timberline Village
    { cx: -680, cz: -520, hw: 102, hd: 80, feather: 54, y: 16.0 },
    // Alpine Ski Village
    { cx: -180, cz: -680, hw: 105, hd: 82, feather: 58, y: 44.0 },
    // Westshore Cove
    { cx: -780, cz: 240, hw: 102, hd: 78, feather: 54, y: 4.5 },
    // Sunset Island resort pad
    { cx: -740, cz: 680, hw: 76, hd: 64, feather: 42, y: 5.2 },
  ];

  let bestW = 0;
  let bestY = 0;
  for (const zf of zones) {
    const dx = Math.max(0, Math.abs(x - zf.cx) - zf.hw);
    const dz = Math.max(0, Math.abs(z - zf.cz) - zf.hd);
    const d = Math.hypot(dx, dz);
    if (d < zf.feather) {
      const w = (1 - smoothstep(0, zf.feather, d)) * (zf.maxW ?? 1);
      if (w > bestW) {
        bestW = w;
        bestY = zf.y;
      }
    }
  }
  return { targetY: bestY, weight: bestW };
}

/**
 * Unified terrain heightfield shared identically between:
 * - CPU collision, player grounding, vehicle suspension, and 2-bone foot IK
 * - Chunk mesh vertex generation
 * - Poisson vegetation scattering
 * - Spline road elevation adaptation
 */
export function getTerrainHeight(x: number, z: number): number {
  const mask = continentMask(x, z);
  const baseHills = worldNoise.fbm(x * 0.0022, z * 0.0022, 5) * 28;
  const micro = detailNoise.fbm(x * 0.012, z * 0.012, 3) * 2.8;

  // Vast Alpine Sierra mountain massif across the north (z < -170)
  const mtnFactor = smoothstep(-135, -620, z) * smoothstep(780, -180, x) * mask;
  const ridges = worldNoise.ridged(x * 0.0024 + 3.2, z * 0.0024 - 1.9, 4);
  const peakBoost = mtnFactor * (28 + ridges * 135);

  // Iconic near-north Sierra Peak above downtown (keeps (-35, -265) high and dramatic)
  const northSpur = Math.exp(-((x + 35) * (x + 35) + (z + 265) * (z + 265)) / (115 * 115));
  const spurBoost = northSpur * (44 + ridges * 24);

  // Desert canyon mesa terraces stretching far east (x > 300)
  const desertFactor = smoothstep(240, 560, x) * mask;
  const mesaSteps =
    desertFactor * Math.round((worldNoise.fbm(x * 0.0032 + 7.1, z * 0.0032, 3) + 0.5) * 4) * 6.5;

  // Natural sea floor descending cleanly below WATER_LEVEL
  const seaDepth = (1 - mask) * -22;
  let h = seaDepth + mask * (6.8 + baseHills * 0.62 + micro) + peakBoost + spurBoost + mesaSteps;

  // Carve Emerald Crater Lake in the western pine forest (-680, -180)
  const lakeDist = Math.hypot(x + 680, z + 180);
  if (lakeDist < 175) {
    const lakeCarve = 1 - smoothstep(55, 175, lakeDist);
    h -= lakeCarve * 19;
  }

  // Gently lift offshore lighthouse island ridge
  const islandDist = Math.hypot(x + 255, z - 245);
  if (islandDist < 76) {
    h = Math.max(h, (1 - smoothstep(18, 76, islandDist)) * 12.5 + micro * 0.6);
  }

  // Lift Sunset Island & Crescent Atoll cleanly above sea level
  const sunDist = Math.hypot(x + 740, z - 680);
  if (sunDist < 185) {
    h = Math.max(h, (1 - smoothstep(45, 185, sunDist)) * 14 + micro * 0.5);
  }
  const atollDist = Math.hypot(x - 80, z - 1080);
  if (atollDist < 145) {
    h = Math.max(h, (1 - smoothstep(32, 145, atollDist)) * 11 + micro * 0.5);
  }

  // Blend engineered plateaus smoothly
  const flat = flatZoneBlend(x, z);
  if (flat.weight > 0) {
    h = h + (flat.targetY - h) * flat.weight;
  }

  return h;
}

/**
 * Finite-difference surface normal for terrain slope detection, splat mapping,
 * vehicle pitch/roll alignment, and IK foot orientation.
 */
export function getTerrainNormal(x: number, z: number, step = 1.5): [number, number, number] {
  const hL = getTerrainHeight(x - step, z);
  const hR = getTerrainHeight(x + step, z);
  const hD = getTerrainHeight(x, z - step);
  const hU = getTerrainHeight(x, z + step);
  const nx = hL - hR;
  const ny = 2 * step;
  const nz = hD - hU;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

/** 0 = flat, 1 = vertical cliff */
export function getTerrainSlope(x: number, z: number): number {
  const [, ny] = getTerrainNormal(x, z);
  return 1 - Math.max(0, Math.min(1, ny));
}

export function isCityZone(x: number, z: number): boolean {
  return Math.abs(x) < 126 && z > -152 && z < 60;
}

export function isAirfieldZone(x: number, z: number): boolean {
  return x > 172 && x < 368 && z > 24 && z < 106;
}

export function isRacewayZone(x: number, z: number): boolean {
  return Math.abs(x - 680) < 190 && Math.abs(z - 420) < 135;
}

export function isPortZone(x: number, z: number): boolean {
  return x > 240 && x < 600 && z > 725 && z < 995;
}

export function getBiome(x: number, z: number, height?: number, slope?: number): BiomeType {
  const h = height ?? getTerrainHeight(x, z);
  const s = slope ?? getTerrainSlope(x, z);

  if (h < WATER_LEVEL - 0.15) return 'ocean';
  if (h < WATER_LEVEL + 2.6 && (z > 30 || Math.hypot(x + 740, z - 680) < 200 || Math.hypot(x - 80, z - 1080) < 160)) {
    return 'beach';
  }
  if (isCityZone(x, z) && s < 0.25) return 'city';
  if (h > 64) return 'snow';
  if (h > 36 || s > 0.36) return 'mountain';
  if (x > 290 && z < 260) return 'desert';

  const moisture = worldNoise.fbm(x * 0.0025 - 22.7, z * 0.0025 + 14.3, 3);
  if (x < -280 || (moisture > 0.05 && h > 4.2)) return 'forest';
  return 'plains';
}

export function getDistrictName(x: number, z: number): string {
  if (isAirfieldZone(x, z)) return 'Mesa Airfield';
  if (isRacewayZone(x, z)) return 'Solstice Raceway';
  if (isPortZone(x, z)) return 'Port Verde';
  if (Math.hypot(x + 255, z - 245) < 82) return 'Beacon Island';
  if (Math.hypot(x + 740, z - 680) < 210) return 'Sunset Island';
  if (Math.hypot(x - 80, z - 1080) < 165) return 'Crescent Atoll';
  if (Math.hypot(x + 680, z + 180) < 165) return 'Crater Lake';
  if (Math.hypot(x + 680, z + 520) < 135) return 'Timberline Village';
  if (Math.hypot(x + 180, z + 680) < 145) return 'Alpine Ski Village';
  if (Math.hypot(x - 780, z + 240) < 145) return 'Canyon Springs';
  if (Math.hypot(x + 780, z - 240) < 135) return 'Westshore Cove';
  if (Math.hypot(x + 55, z - 165) < 75) return 'Solstice Pier';
  if (x < -90 && z > 110 && x > -340) return 'Solstice Harbor';
  if (isCityZone(x, z)) {
    return z < -60 ? 'North Meridian' : 'Downtown Solstice';
  }
  if (z > 40 && getTerrainHeight(x, z) < 5) return 'Palm Cove Beach';
  if (z < -210 && getTerrainHeight(x, z) > 28) return 'Sierra Peaks';
  if (x > 290 && z < 260) return 'Redrock Canyon';
  if (x < -300) return 'Emerald Forest';
  if (getTerrainHeight(x, z) < WATER_LEVEL) return 'Solstice Bay';
  return 'Coastal Highlands';
}
