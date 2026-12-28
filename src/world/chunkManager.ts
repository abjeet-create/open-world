import * as THREE from 'three';
import {
  createRng,
  getBiome,
  getTerrainHeight,
  getTerrainNormal,
  getTerrainSlope,
  isAirfieldZone,
  isCityZone,
  isPortZone,
  isRacewayZone,
} from './noise';
import { samplePoissonDisk } from './poisson';
import { RoadNetwork } from './roads';
import { DOWNTOWN_HELIPADS } from '../game/rooftopChallenge';
import { CHUNK_SIZE, WATER_LEVEL, WORLD_HALF_SIZE } from './types';
import { applyWindSway, WindUniforms } from './wind';

interface LoadedChunk {
  key: string;
  cx: number;
  cz: number;
  lod: number;
  group: THREE.Group;
  disposables: THREE.BufferGeometry[];
}

export interface ChunkStreamManager {
  group: THREE.Group;
  update: (px: number, pz: number, streamRadius: number, qualityScale: number) => number;
  dispose: () => void;
  getLoadedCount: () => number;
}

/**
 * Spatial Chunk Streaming manager with 2-tier LOD terrain meshes and
 * Bridson Poisson-scattered instanced vegetation/rocks per chunk.
 * Seamlessly streams world content in/out around the player position.
 */
export function createChunkStreamManager(
  terrainMat: THREE.MeshStandardMaterial,
  wind: WindUniforms,
  roads: RoadNetwork,
  isSoftwareGl: boolean
): ChunkStreamManager {
  const group = new THREE.Group();
  const chunks = new Map<string, LoadedChunk>();

  // Coarse distant continent skirt so distant Alpine peaks, Redrock mesas, and islands
  // rise smoothly on the horizon well beyond the active detailed chunk radius.
  const farSegs = isSoftwareGl ? 72 : 112;
  const farGeo = new THREE.PlaneGeometry(WORLD_HALF_SIZE * 2, WORLD_HALF_SIZE * 2, farSegs, farSegs);
  farGeo.rotateX(-Math.PI / 2);
  {
    const fPos = farGeo.attributes.position as THREE.BufferAttribute;
    const fNorm = farGeo.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < fPos.count; i++) {
      const wx = fPos.getX(i);
      const wz = fPos.getZ(i);
      fPos.setY(i, getTerrainHeight(wx, wz) - 2.4);
      const [nx, ny, nz] = getTerrainNormal(wx, wz, 8.0);
      fNorm.setXYZ(i, nx, ny, nz);
    }
    fPos.needsUpdate = true;
    fNorm.needsUpdate = true;
    farGeo.computeBoundingSphere();
  }
  const farMesh = new THREE.Mesh(farGeo, terrainMat);
  farMesh.receiveShadow = false;
  group.add(farMesh);

  // Shared vegetation & rock geometries (bottom-center pivoted)
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.28, 3.2, 6);
  trunkGeo.translate(0, 1.6, 0);

  const pineGeo1 = new THREE.ConeGeometry(2.1, 4.4, 7);
  pineGeo1.translate(0, 3.6, 0);
  const pineGeo2 = new THREE.ConeGeometry(1.5, 3.6, 7);
  pineGeo2.translate(0, 6.0, 0);

  const palmTrunkGeo = new THREE.CylinderGeometry(0.14, 0.26, 6.8, 6);
  palmTrunkGeo.translate(0, 3.4, 0);
  const palmCrownGeo = new THREE.ConeGeometry(2.9, 1.4, 7);
  palmCrownGeo.scale(1.15, 0.52, 1.15);
  palmCrownGeo.rotateX(Math.PI);
  palmCrownGeo.translate(0, 7.0, 0);

  const rockGeo = new THREE.DodecahedronGeometry(1.15, 0);
  rockGeo.scale(1.2, 0.72, 1.0);
  rockGeo.translate(0, 0.5, 0);

  const shrubGeo = new THREE.IcosahedronGeometry(0.85, 0);
  shrubGeo.scale(1.25, 0.65, 1.1);
  shrubGeo.translate(0, 0.35, 0);

  // Shared PBR materials with wind vertex sway injected on foliage
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4634, roughness: 0.92, metalness: 0 });
  const pineMat = applyWindSway(
    new THREE.MeshStandardMaterial({ color: 0x2f5434, roughness: 0.85, metalness: 0 }),
    wind,
    0.26,
    2.2,
    1.5
  );
  const palmMat = applyWindSway(
    new THREE.MeshStandardMaterial({ color: 0x3b6e32, roughness: 0.78, metalness: 0, side: THREE.DoubleSide }),
    wind,
    0.42,
    4.8,
    1.8
  );
  const shrubMat = applyWindSway(
    new THREE.MeshStandardMaterial({ color: 0x466b32, roughness: 0.88, metalness: 0 }),
    wind,
    0.16,
    0.15,
    2.2
  );
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x6e6a62, roughness: 0.95, metalness: 0.04 });

  const _dummy = new THREE.Object3D();
  const _color = new THREE.Color();

  function buildTerrainGeo(cx: number, cz: number, segments: number): THREE.PlaneGeometry {
    const geo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, segments, segments);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    const norm = geo.attributes.normal as THREE.BufferAttribute;
    const originX = cx * CHUNK_SIZE;
    const originZ = cz * CHUNK_SIZE;

    for (let i = 0; i < pos.count; i++) {
      const wx = originX + pos.getX(i);
      const wz = originZ + pos.getZ(i);
      pos.setY(i, getTerrainHeight(wx, wz));
      const [nx, ny, nz] = getTerrainNormal(wx, wz, 2.0);
      norm.setXYZ(i, nx, ny, nz);
    }
    pos.needsUpdate = true;
    norm.needsUpdate = true;
    geo.computeBoundingSphere();
    return geo;
  }

  function populateChunkProps(
    cx: number,
    cz: number,
    chunkGroup: THREE.Group,
    densityScale: number
  ) {
    const originX = cx * CHUNK_SIZE - CHUNK_SIZE / 2;
    const originZ = cz * CHUNK_SIZE - CHUNK_SIZE / 2;
    const seed = ((cx * 73856093) ^ (cz * 19349663)) >>> 0;
    const rng = createRng(seed + 19);

    const spacing = Math.max(8, Math.round(13 / Math.max(0.4, densityScale)));
    const pts = samplePoissonDisk(originX, originZ, CHUNK_SIZE, CHUNK_SIZE, spacing, seed, 14, (x, z) => {
      const h = getTerrainHeight(x, z);
      if (h < WATER_LEVEL + 0.55) return false;
      if (isAirfieldZone(x, z) || isRacewayZone(x, z) || isPortZone(x, z)) return false;
      for (const pad of DOWNTOWN_HELIPADS) {
        if (pad.isGround && Math.hypot(x - pad.x, z - pad.z) < pad.deckSize * 0.5 + 8.5) {
          return false;
        }
      }
      const roadInfo = roads.distanceToNearestRoad(x, z);
      if (roadInfo.road && roadInfo.dist < roadInfo.road.width * 0.72 + 2.5) return false;
      if (isCityZone(x, z)) {
        // Allow sparse avenue palms only outside core buildings
        return Math.abs(x) > 102 || z > 36;
      }
      return true;
    });

    const pineMats: Array<{ m: THREE.Matrix4; c: THREE.Color }> = [];
    const palmMats: Array<{ m: THREE.Matrix4; c: THREE.Color }> = [];
    const shrubMats: Array<{ m: THREE.Matrix4; c: THREE.Color }> = [];
    const rockMats: Array<{ m: THREE.Matrix4; c: THREE.Color }> = [];

    for (const p of pts) {
      const h = getTerrainHeight(p.x, p.z);
      const slope = getTerrainSlope(p.x, p.z);
      const biome = getBiome(p.x, p.z, h, slope);
      const scale = 0.85 + rng() * 0.42;
      const rotY = rng() * Math.PI * 2;

      _dummy.position.set(p.x, h - 0.12, p.z);
      _dummy.rotation.set(0, rotY, 0);
      _dummy.scale.setScalar(scale);
      _dummy.updateMatrix();

      if (biome === 'beach' || biome === 'city') {
        if (rng() < 0.75) {
          const tint = new THREE.Color().setHSL(0.27 + (rng() - 0.5) * 0.04, 0.34, 0.38 + rng() * 0.08);
          palmMats.push({ m: _dummy.matrix.clone(), c: tint });
        }
      } else if (biome === 'forest' || (biome === 'plains' && slope < 0.2 && rng() < 0.55)) {
        if (slope < 0.26) {
          const tint = new THREE.Color().setHSL(0.32 + (rng() - 0.5) * 0.05, 0.32, 0.26 + rng() * 0.09);
          pineMats.push({ m: _dummy.matrix.clone(), c: tint });
        } else {
          rockMats.push({ m: _dummy.matrix.clone(), c: new THREE.Color(0x747068) });
        }
      } else if (biome === 'mountain' || biome === 'snow') {
        if (slope > 0.22 || biome === 'snow' || rng() < 0.58) {
          _dummy.scale.set(scale * (0.9 + rng() * 0.6), scale * (0.7 + rng() * 0.5), scale * (0.9 + rng() * 0.5));
          _dummy.updateMatrix();
          const v = 0.4 + rng() * 0.18;
          rockMats.push({ m: _dummy.matrix.clone(), c: new THREE.Color(v, v * 0.98, v * 0.94) });
        } else {
          pineMats.push({ m: _dummy.matrix.clone(), c: new THREE.Color(0x284733) });
        }
      } else if (biome === 'desert') {
        if (rng() < 0.6) {
          _dummy.scale.set(scale * 1.1, scale * 0.75, scale * 1.0);
          _dummy.updateMatrix();
          rockMats.push({ m: _dummy.matrix.clone(), c: new THREE.Color(0x9b6447) });
        } else {
          shrubMats.push({ m: _dummy.matrix.clone(), c: new THREE.Color(0x6c7542) });
        }
      } else {
        shrubMats.push({ m: _dummy.matrix.clone(), c: new THREE.Color(0x4b7035) });
      }
    }

    if (pineMats.length > 0) {
      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, pineMats.length);
      const c1 = new THREE.InstancedMesh(pineGeo1, pineMat, pineMats.length);
      const c2 = new THREE.InstancedMesh(pineGeo2, pineMat, pineMats.length);
      pineMats.forEach((item, i) => {
        trunks.setMatrixAt(i, item.m);
        c1.setMatrixAt(i, item.m);
        c2.setMatrixAt(i, item.m);
        c1.setColorAt(i, item.c);
        c2.setColorAt(i, _color.copy(item.c).multiplyScalar(1.12));
      });
      trunks.castShadow = !isSoftwareGl;
      c1.castShadow = !isSoftwareGl;
      trunks.computeBoundingSphere();
      c1.computeBoundingSphere();
      c2.computeBoundingSphere();
      chunkGroup.add(trunks, c1, c2);
    }

    if (palmMats.length > 0) {
      const trunks = new THREE.InstancedMesh(palmTrunkGeo, trunkMat, palmMats.length);
      const crowns = new THREE.InstancedMesh(palmCrownGeo, palmMat, palmMats.length);
      palmMats.forEach((item, i) => {
        trunks.setMatrixAt(i, item.m);
        crowns.setMatrixAt(i, item.m);
        crowns.setColorAt(i, item.c);
      });
      trunks.computeBoundingSphere();
      crowns.computeBoundingSphere();
      chunkGroup.add(trunks, crowns);
    }

    if (shrubMats.length > 0) {
      const shrubs = new THREE.InstancedMesh(shrubGeo, shrubMat, shrubMats.length);
      shrubMats.forEach((item, i) => {
        shrubs.setMatrixAt(i, item.m);
        shrubs.setColorAt(i, item.c);
      });
      shrubs.computeBoundingSphere();
      chunkGroup.add(shrubs);
    }

    if (rockMats.length > 0) {
      const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockMats.length);
      rockMats.forEach((item, i) => {
        rocks.setMatrixAt(i, item.m);
        rocks.setColorAt(i, item.c);
      });
      rocks.computeBoundingSphere();
      chunkGroup.add(rocks);
    }
  }

  function createChunk(cx: number, cz: number, lod: number, densityScale: number): LoadedChunk {
    const key = `${cx},${cz}`;
    const chunkGroup = new THREE.Group();
    const segments = lod === 0 ? (isSoftwareGl ? 14 : 24) : 10;
    const terrainGeo = buildTerrainGeo(cx, cz, segments);
    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.position.set(cx * CHUNK_SIZE, 0, cz * CHUNK_SIZE);
    terrainMesh.receiveShadow = !isSoftwareGl;
    chunkGroup.add(terrainMesh);

    if (lod === 0) {
      populateChunkProps(cx, cz, chunkGroup, densityScale);
    } else {
      populateChunkProps(cx, cz, chunkGroup, densityScale * 0.45);
    }

    group.add(chunkGroup);
    return {
      key,
      cx,
      cz,
      lod,
      group: chunkGroup,
      disposables: [terrainGeo],
    };
  }

  function disposeChunk(chunk: LoadedChunk) {
    group.remove(chunk.group);
    for (const g of chunk.disposables) g.dispose();
  }

  const update = (px: number, pz: number, streamRadius: number, qualityScale: number): number => {
    const pCx = Math.floor((px + CHUNK_SIZE / 2) / CHUNK_SIZE);
    const pCz = Math.floor((pz + CHUNK_SIZE / 2) / CHUNK_SIZE);
    const radius = Math.max(2, Math.min(6, Math.round(streamRadius)));
    const wanted = new Set<string>();

    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const cx = pCx + dx;
        const cz = pCz + dz;
        const dist = Math.hypot(dx, dz);
        if (dist > radius + 0.55) continue;
        const key = `${cx},${cz}`;
        wanted.add(key);

        const desiredLod = dist <= 1.8 ? 0 : 1;
        const existing = chunks.get(key);
        if (!existing) {
          chunks.set(key, createChunk(cx, cz, desiredLod, qualityScale));
        } else if (existing.lod !== desiredLod && dist < 1.5) {
          disposeChunk(existing);
          chunks.set(key, createChunk(cx, cz, desiredLod, qualityScale));
        }
      }
    }

    for (const [key, chunk] of chunks) {
      if (!wanted.has(key)) {
        disposeChunk(chunk);
        chunks.delete(key);
      }
    }

    return chunks.size;
  };

  const dispose = () => {
    for (const chunk of chunks.values()) disposeChunk(chunk);
    chunks.clear();
    farGeo.dispose();
    trunkGeo.dispose();
    pineGeo1.dispose();
    pineGeo2.dispose();
    palmTrunkGeo.dispose();
    palmCrownGeo.dispose();
    rockGeo.dispose();
    shrubGeo.dispose();
  };

  return {
    group,
    update,
    dispose,
    getLoadedCount: () => chunks.size,
  };
}
