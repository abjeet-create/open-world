import * as THREE from 'three';
import { createRng, getTerrainHeight } from './noise';
import { WATER_LEVEL } from './types';

export interface SplineRoadDef {
  id: string;
  name: string;
  width: number;
  closed: boolean;
  isRail?: boolean;
  curve: THREE.CatmullRomCurve3;
  samples: Array<{ x: number; y: number; z: number; tx: number; tz: number }>;
}

export interface RoadNetwork {
  roads: SplineRoadDef[];
  railCurve: THREE.CatmullRomCurve3;
  group: THREE.Group;
  distanceToNearestRoad: (x: number, z: number) => { dist: number; road: SplineRoadDef | null; y: number };
}

function sampleCurve(curve: THREE.CatmullRomCurve3, count: number, minY?: number) {
  const samples: Array<{ x: number; y: number; z: number; tx: number; tz: number }> = [];
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t);
    const len = Math.hypot(tan.x, tan.z) || 1;
    const terrainY = getTerrainHeight(p.x, p.z);
    const y = Math.max(terrainY + 0.16, minY ?? -Infinity);
    samples.push({ x: p.x, y, z: p.z, tx: tan.x / len, tz: tan.z / len });
  }
  return samples;
}

function createRoadTexture(isRail: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  if (isRail) {
    ctx.fillStyle = '#5a5045';
    ctx.fillRect(0, 0, 256, 256);
    // Wooden railway sleepers
    ctx.fillStyle = '#3b2e23';
    for (let y = 0; y < 256; y += 32) {
      ctx.fillRect(28, y + 4, 200, 12);
    }
    // Dual steel rails
    ctx.fillStyle = '#9aa3ad';
    ctx.fillRect(62, 0, 12, 256);
    ctx.fillRect(182, 0, 12, 256);
  } else {
    // Rich weathered asphalt with subtle seeded aggregate grain
    ctx.fillStyle = '#282c32';
    ctx.fillRect(0, 0, 256, 256);
    const rng = createRng(4207);
    for (let i = 0; i < 3200; i++) {
      const gx = Math.floor(rng() * 256);
      const gy = Math.floor(rng() * 256);
      const sz = rng() > 0.7 ? 2 : 1;
      ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.022)' : 'rgba(0,0,0,0.065)';
      ctx.fillRect(gx, gy, sz, sz);
    }
    // White shoulder lines
    ctx.fillStyle = '#d4d8dd';
    ctx.fillRect(10, 0, 6, 256);
    ctx.fillRect(240, 0, 6, 256);
    // Dashed amber double center line
    ctx.fillStyle = '#e0a534';
    for (let y = 8; y < 256; y += 64) {
      ctx.fillRect(122, y, 5, 36);
      ctx.fillRect(130, y, 5, 36);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Pure geometry builder generating terrain-conforming spline road ribbons,
 * curb embankments, and bridge piers when crossing water.
 */
function buildSplineRibbonGeometry(
  samples: Array<{ x: number; y: number; z: number; tx: number; tz: number }>,
  halfWidth: number,
  uvRepeatLen: number
): THREE.BufferGeometry {
  const n = samples.length;
  const positions = new Float32Array(n * 2 * 3);
  const normals = new Float32Array(n * 2 * 3);
  const uvs = new Float32Array(n * 2 * 2);
  const indices: number[] = [];

  let arcLen = 0;
  for (let i = 0; i < n; i++) {
    const s = samples[i];
    if (i > 0) {
      const p = samples[i - 1];
      arcLen += Math.hypot(s.x - p.x, s.z - p.z);
    }
    const rx = -s.tz;
    const rz = s.tx;
    const vi = i * 2;
    positions[vi * 3] = s.x - rx * halfWidth;
    positions[vi * 3 + 1] = s.y;
    positions[vi * 3 + 2] = s.z - rz * halfWidth;

    positions[(vi + 1) * 3] = s.x + rx * halfWidth;
    positions[(vi + 1) * 3 + 1] = s.y;
    positions[(vi + 1) * 3 + 2] = s.z + rz * halfWidth;

    normals[vi * 3 + 1] = 1;
    normals[(vi + 1) * 3 + 1] = 1;

    const vCoord = arcLen / uvRepeatLen;
    uvs[vi * 2] = 0;
    uvs[vi * 2 + 1] = vCoord;
    uvs[(vi + 1) * 2] = 1;
    uvs[(vi + 1) * 2 + 1] = vCoord;

    if (i < n - 1) {
      const a = vi;
      const b = vi + 1;
      const c = vi + 2;
      const d = vi + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Shared spline definitions used by both the 3D builder and pure unit tests */
export function buildRoadDefs(): SplineRoadDef[] {
  const specs: Array<{
    id: string;
    name: string;
    width: number;
    closed: boolean;
    isRail?: boolean;
    minY?: number;
    pts: Array<[number, number]>;
    segments: number;
  }> = [
    {
      id: 'coastal_highway',
      name: 'Pacific Solstice Loop',
      width: 11.5,
      closed: true,
      minY: WATER_LEVEL + 2.8,
      segments: 160,
      pts: [
        [0, 38],
        [75, 58],
        [152, 32],
        [182, -40],
        [158, -125],
        [52, -158],
        [-58, -148],
        [-138, -88],
        [-145, 5],
        [-95, 56],
      ],
    },
    {
      id: 'meridian_ave',
      name: 'Meridian Avenue',
      width: 10,
      closed: false,
      minY: 4.5,
      segments: 48,
      pts: [
        [0, 56],
        [0, 0],
        [0, -60],
        [0, -142],
      ],
    },
    {
      id: 'solstice_blvd',
      name: 'Solstice Boulevard',
      width: 9.5,
      closed: false,
      minY: 4.5,
      segments: 56,
      pts: [
        [-136, -32],
        [-50, -32],
        [0, -32],
        [60, -32],
        [176, -32],
      ],
    },
    {
      id: 'harbor_bridge',
      name: 'Beacon Causeway',
      width: 9.5,
      closed: false,
      minY: WATER_LEVEL + 3.6,
      segments: 60,
      pts: [
        [-95, 56],
        [-128, 128],
        [-168, 188],
        [-228, 228],
      ],
    },
    {
      id: 'mountain_pass',
      name: 'Sierra Switchback',
      width: 8.5,
      closed: false,
      minY: 5,
      segments: 88,
      pts: [
        [52, -158],
        [98, -205],
        [32, -238],
        [-52, -252],
        [-118, -215],
        [-138, -148],
      ],
    },
    {
      id: 'airfield_road',
      name: 'Mesa Airfield Access',
      width: 10,
      closed: false,
      minY: 4.2,
      segments: 44,
      pts: [
        [152, 32],
        [192, 58],
        [242, 66],
      ],
    },
    {
      id: 'rail_loop',
      name: 'Solstice Rail Line',
      width: 5.4,
      closed: true,
      isRail: true,
      minY: WATER_LEVEL + 4.4,
      segments: 190,
      pts: [
        [-178, 86],
        [-45, 98],
        [112, 108],
        [245, 112],
        [295, 0],
        [248, -152],
        [118, -198],
        [-12, -184],
        [-172, -148],
        [-215, -24],
      ],
    },
    {
      id: 'grand_expressway',
      name: 'Grand Coastal Expressway',
      width: 15,
      closed: true,
      minY: WATER_LEVEL + 4.8,
      segments: 260,
      pts: [
        [0, 125],
        [165, 380],
        [420, 740],
        [680, 560],
        [960, 260],
        [1020, -80],
        [820, -420],
        [340, -690],
        [-180, -680],
        [-680, -520],
        [-840, -140],
        [-780, 240],
        [-520, 140],
      ],
    },
    {
      id: 'sunset_bridge',
      name: 'Solstice Bay Bridge',
      width: 13.5,
      closed: false,
      minY: WATER_LEVEL + 10.5,
      segments: 90,
      pts: [
        [-780, 240],
        [-765, 455],
        [-740, 680],
        [-490, 510],
        [-255, 245],
      ],
    },
    {
      id: 'raceway_oval',
      name: 'Solstice Speedway Track',
      width: 18,
      closed: true,
      minY: 7.68,
      segments: 140,
      pts: [
        [540, 360],
        [680, 342],
        [820, 360],
        [835, 420],
        [820, 480],
        [680, 498],
        [540, 480],
        [525, 420],
      ],
    },
    {
      id: 'canyon_highway',
      name: 'Redrock Spine Highway',
      width: 12.5,
      closed: false,
      minY: 6.5,
      segments: 96,
      pts: [
        [270, 66],
        [440, -15],
        [620, -110],
        [780, -240],
        [960, -80],
        [960, 260],
      ],
    },
    {
      id: 'timberline_road',
      name: 'Emerald Lake Drive',
      width: 11,
      closed: false,
      minY: 6.0,
      segments: 92,
      pts: [
        [-145, 5],
        [-360, -25],
        [-520, -110],
        [-680, -340],
        [-680, -520],
      ],
    },
    {
      id: 'alpine_ascent',
      name: 'Peak Ridge Switchback',
      width: 10.5,
      closed: false,
      minY: 10,
      segments: 96,
      pts: [
        [32, -238],
        [-65, -365],
        [-210, -445],
        [-90, -545],
        [-180, -680],
      ],
    },
  ];

  return specs.map((spec) => {
    const vecs = spec.pts.map(([x, z]) => {
      const y = Math.max(getTerrainHeight(x, z) + 0.18, spec.minY ?? -Infinity);
      return new THREE.Vector3(x, y, z);
    });
    const curve = new THREE.CatmullRomCurve3(vecs, spec.closed, 'catmullrom', 0.45);
    const samples = sampleCurve(curve, spec.segments, spec.minY);
    return {
      id: spec.id,
      name: spec.name,
      width: spec.width,
      closed: spec.closed,
      isRail: spec.isRail,
      curve,
      samples,
    };
  });
}

export function queryDistanceToRoads(
  roads: SplineRoadDef[],
  x: number,
  z: number
): { dist: number; road: SplineRoadDef | null; y: number } {
  let bestDist = Infinity;
  let bestRoad: SplineRoadDef | null = null;
  let bestY = getTerrainHeight(x, z);

  for (let r = 0; r < roads.length; r++) {
    const road = roads[r];
    const s = road.samples;
    for (let i = 0; i < s.length; i += 2) {
      const d = Math.hypot(x - s[i].x, z - s[i].z);
      if (d < bestDist) {
        bestDist = d;
        bestRoad = road;
        bestY = s[i].y;
      }
    }
  }
  return { dist: bestDist, road: bestRoad, y: bestY };
}

export function createRoadNetwork(): RoadNetwork {
  const roads = buildRoadDefs();
  const group = new THREE.Group();

  const asphaltTex = createRoadTexture(false);
  const railTex = createRoadTexture(true);

  const roadMat = new THREE.MeshStandardMaterial({
    map: asphaltTex,
    color: 0xffffff,
    roughness: 0.84,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const railMat = new THREE.MeshStandardMaterial({
    map: railTex,
    color: 0xffffff,
    roughness: 0.72,
    metalness: 0.35,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const pierMat = new THREE.MeshStandardMaterial({ color: 0x6b7078, roughness: 0.9, metalness: 0.08 });
  const lampPoleMat = new THREE.MeshStandardMaterial({ color: 0x2e3642, roughness: 0.5, metalness: 0.65 });
  const lampGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfff0c2,
    emissive: 0xffd078,
    emissiveIntensity: 1.4,
    roughness: 0.3,
  });

  const pierPositions: THREE.Vector3[] = [];
  const lampPositions: Array<{ x: number; y: number; z: number; nx: number; nz: number }> = [];

  for (const road of roads) {
    const geo = buildSplineRibbonGeometry(road.samples, road.width / 2, road.isRail ? 8 : 14);
    const mesh = new THREE.Mesh(geo, road.isRail ? railMat : roadMat);
    mesh.receiveShadow = true;
    group.add(mesh);

    // Collect bridge piers over water or deep valleys
    for (let i = 0; i < road.samples.length; i += 4) {
      const s = road.samples[i];
      const groundY = getTerrainHeight(s.x, s.z);
      if (s.y - groundY > 1.8) {
        pierPositions.push(new THREE.Vector3(s.x, s.y, s.z));
      }
      if (!road.isRail && i % 8 === 0) {
        const rx = -s.tz;
        const rz = s.tx;
        const side = i % 16 === 0 ? 1 : -1;
        lampPositions.push({
          x: s.x + rx * (road.width / 2 + 1.1) * side,
          y: s.y,
          z: s.z + rz * (road.width / 2 + 1.1) * side,
          nx: rx * side,
          nz: rz * side,
        });
      }
    }
  }

  // Instanced bridge piers
  if (pierPositions.length > 0) {
    const pierGeo = new THREE.BoxGeometry(2.6, 18, 5.2);
    const pierInst = new THREE.InstancedMesh(pierGeo, pierMat, pierPositions.length);
    const dummy = new THREE.Object3D();
    pierPositions.forEach((p, idx) => {
      dummy.position.set(p.x, p.y - 9.2, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pierInst.setMatrixAt(idx, dummy.matrix);
    });
    pierInst.computeBoundingSphere();
    group.add(pierInst);
  }

  // Instanced street lamps along roads
  if (lampPositions.length > 0) {
    const poleGeo = new THREE.CylinderGeometry(0.11, 0.16, 6.2, 6);
    const headGeo = new THREE.BoxGeometry(1.1, 0.25, 0.45);
    const poleInst = new THREE.InstancedMesh(poleGeo, lampPoleMat, lampPositions.length);
    const headInst = new THREE.InstancedMesh(headGeo, lampGlowMat, lampPositions.length);
    const dummy = new THREE.Object3D();

    lampPositions.forEach((lp, i) => {
      dummy.position.set(lp.x, lp.y + 3.1, lp.z);
      dummy.rotation.set(0, Math.atan2(lp.nx, lp.nz), 0);
      dummy.updateMatrix();
      poleInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(lp.x - lp.nx * 0.65, lp.y + 6.1, lp.z - lp.nz * 0.65);
      dummy.updateMatrix();
      headInst.setMatrixAt(i, dummy.matrix);
    });
    poleInst.computeBoundingSphere();
    headInst.computeBoundingSphere();
    group.add(poleInst, headInst);
  }

  const railDef = roads.find((r) => r.isRail)!;

  return {
    roads,
    railCurve: railDef.curve,
    group,
    distanceToNearestRoad: (x: number, z: number) => queryDistanceToRoads(roads, x, z),
  };
}
