import { createRng } from './noise';

export interface Point2D {
  x: number;
  z: number;
}

/**
 * Bridson's Poisson Disk Sampling algorithm (O(N)) generating organic,
 * blue-noise distributed points with a guaranteed minimum spacing radius.
 * Avoids repetitive grid patterns for trees, rocks, bushes, and world props.
 */
export function samplePoissonDisk(
  minX: number,
  minZ: number,
  width: number,
  depth: number,
  minDistance: number,
  seed: number,
  maxAttempts = 20,
  accept?: (x: number, z: number) => boolean
): Point2D[] {
  const rng = createRng(seed);
  const cellSize = minDistance / Math.SQRT2;
  const cols = Math.max(1, Math.ceil(width / cellSize));
  const rows = Math.max(1, Math.ceil(depth / cellSize));
  const grid = new Int32Array(cols * rows).fill(-1);

  const points: Point2D[] = [];
  const active: number[] = [];

  const gridIdx = (x: number, z: number): number => {
    const c = Math.floor((x - minX) / cellSize);
    const r = Math.floor((z - minZ) / cellSize);
    if (c < 0 || c >= cols || r < 0 || r >= rows) return -1;
    return r * cols + c;
  };

  const isFarEnough = (x: number, z: number): boolean => {
    const c = Math.floor((x - minX) / cellSize);
    const r = Math.floor((z - minZ) / cellSize);
    const minSq = minDistance * minDistance;
    for (let dz = -2; dz <= 2; dz++) {
      const rr = r + dz;
      if (rr < 0 || rr >= rows) continue;
      for (let dx = -2; dx <= 2; dx++) {
        const cc = c + dx;
        if (cc < 0 || cc >= cols) continue;
        const pIdx = grid[rr * cols + cc];
        if (pIdx !== -1) {
          const p = points[pIdx];
          const ddx = p.x - x;
          const ddz = p.z - z;
          if (ddx * ddx + ddz * ddz < minSq) return false;
        }
      }
    }
    return true;
  };

  const startX = minX + rng() * width;
  const startZ = minZ + rng() * depth;
  const startIdx = gridIdx(startX, startZ);
  if (startIdx >= 0) {
    points.push({ x: startX, z: startZ });
    grid[startIdx] = 0;
    active.push(0);
  }

  while (active.length > 0) {
    const randActive = Math.floor(rng() * active.length);
    const pointIdx = active[randActive];
    const origin = points[pointIdx];
    let placed = false;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const angle = rng() * Math.PI * 2;
      const radius = minDistance * (1 + rng());
      const nx = origin.x + Math.cos(angle) * radius;
      const nz = origin.z + Math.sin(angle) * radius;
      if (nx < minX || nx >= minX + width || nz < minZ || nz >= minZ + depth) continue;
      if (!isFarEnough(nx, nz)) continue;

      const idx = points.length;
      points.push({ x: nx, z: nz });
      const gi = gridIdx(nx, nz);
      if (gi >= 0) grid[gi] = idx;
      active.push(idx);
      placed = true;
      break;
    }

    if (!placed) {
      active[randActive] = active[active.length - 1];
      active.pop();
    }
  }

  return accept ? points.filter((p) => accept(p.x, p.z)) : points;
}
