import * as THREE from 'three';
import { createRng, getTerrainHeight } from './noise';
import { PROPERTIES, WATER_LEVEL } from './types';
import { applyWindSway, WindUniforms } from './wind';
import { DOWNTOWN_HELIPADS } from '../game/rooftopChallenge';
import { SPEED_TRAPS, STUNT_RAMPS } from '../game/openWorldActivities';
import { buildRoadDefs, queryDistanceToRoads } from './roads';

export interface BuildingCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  maxY: number;
}

export interface HelipadSurface {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  isGround: boolean;
}

export interface StashItem {
  id: string;
  x: number;
  y: number;
  z: number;
  collected: boolean;
  mesh: THREE.Group;
}

export interface LandmarkWorld {
  group: THREE.Group;
  colliders: BuildingCollider[];
  helipads: HelipadSurface[];
  stashes: StashItem[];
  windowMat: THREE.MeshStandardMaterial;
  lighthouseBeam: THREE.Mesh;
  updateNightLights: (nightFactor: number, elapsed: number) => void;
}

function createWindowFacadeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#2d3748';
  ctx.fillRect(0, 0, 128, 256);

  const rng = createRng(9931);
  for (let y = 8; y < 248; y += 18) {
    for (let x = 8; x < 120; x += 20) {
      const lit = rng();
      if (lit > 0.62) {
        ctx.fillStyle = lit > 0.85 ? '#ffe7a6' : '#8ec5ea';
      } else {
        ctx.fillStyle = '#192230';
      }
      ctx.fillRect(x, y, 14, 11);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createRunwayTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#252930';
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = '#d4d8dc';
  ctx.fillRect(0, 6, 512, 4);
  ctx.fillRect(0, 118, 512, 4);
  // Center dashed line
  for (let x = 24; x < 488; x += 48) {
    ctx.fillRect(x, 60, 26, 8);
  }
  // Threshold stripes
  for (let y = 18; y < 110; y += 16) {
    ctx.fillRect(10, y, 18, 9);
    ctx.fillRect(484, y, 18, 9);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPodiumTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#2a323f';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#1b222c';
  ctx.fillRect(0, 0, 256, 10);
  for (let x = 10; x < 246; x += 32) {
    ctx.fillStyle = '#3d5873';
    ctx.fillRect(x, 18, 22, 34);
    ctx.fillStyle = 'rgba(255, 232, 175, 0.25)';
    ctx.fillRect(x + 2, 20, 18, 12);
    ctx.fillStyle = '#1b222c';
    ctx.fillRect(x, 52, 22, 12);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createVillageFacadeTexture(style: 'desert' | 'coastal' | 'alpine'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  if (style === 'desert') {
    ctx.fillStyle = '#c89b72';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#a8764f';
    ctx.fillRect(0, 108, 128, 20);
    ctx.fillRect(0, 0, 128, 8);
  } else if (style === 'alpine') {
    ctx.fillStyle = '#6f472c';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#53321d';
    for (let y = 0; y < 128; y += 10) ctx.fillRect(0, y, 128, 2);
  } else {
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#94a3b8';
    for (let y = 0; y < 128; y += 12) ctx.fillRect(0, y, 128, 2);
  }
  // Framed windows + ground door
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 3; col++) {
      const wx = 14 + col * 36;
      const wy = 22 + row * 40;
      ctx.fillStyle = style === 'desert' ? '#3f2c1f' : style === 'alpine' ? '#3d2415' : '#334155';
      ctx.fillRect(wx - 2, wy - 2, 24, 26);
      ctx.fillStyle = style === 'alpine' ? '#f5c76b' : style === 'desert' ? '#32485c' : '#537694';
      ctx.fillRect(wx, wy, 20, 22);
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(wx + 2, wy + 2, 7, 18);
    }
  }
  // Subtle wood doorway
  ctx.fillStyle = style === 'coastal' ? '#3b5978' : '#3a261a';
  ctx.fillRect(52, 92, 24, 36);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createGrandstandTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 256, 128);
  const tierColors = ['#475569', '#334155', '#64748b', '#475569'];
  for (let y = 12; y < 96; y += 12) {
    ctx.fillStyle = tierColors[(y / 12) % tierColors.length];
    ctx.fillRect(0, y, 256, 8);
  }
  // White vertical aisles
  ctx.fillStyle = '#94a3b8';
  for (let x = 28; x < 256; x += 48) {
    ctx.fillRect(x, 12, 4, 84);
  }
  // Amber racing apron & dark lower concrete wall
  ctx.fillStyle = '#d97706';
  ctx.fillRect(0, 96, 256, 10);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 106, 256, 22);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createCheckeredBannerTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 32;
  const ctx = c.getContext('2d')!;
  const sz = 16;
  for (let y = 0; y < 32; y += sz) {
    for (let x = 0; x < 256; x += sz) {
      ctx.fillStyle = ((x / sz) + (y / sz)) % 2 === 0 ? '#f8fafc' : '#0f172a';
      ctx.fillRect(x, y, sz, sz);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Handcrafted Downtown Metropolis, Harbor Marina & Lighthouse,
 * Beacon Island, Mesa Airfield, Alpine Observation Tower, Flags,
 * Property Beacons, and Collectible Stashes.
 */
export function createLandmarks(wind: WindUniforms): LandmarkWorld {
  const group = new THREE.Group();
  const colliders: BuildingCollider[] = [];
  const windowTex = createWindowFacadeTexture();

  const windowMat = new THREE.MeshStandardMaterial({
    map: windowTex,
    color: 0xffffff,
    emissive: 0xffe0a0,
    emissiveMap: windowTex,
    emissiveIntensity: 0.25,
    roughness: 0.35,
    metalness: 0.55,
  });

  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xbec2c6, roughness: 0.86, metalness: 0.05 });
  const podiumMat = new THREE.MeshStandardMaterial({ map: createPodiumTexture(), color: 0xffffff, roughness: 0.42, metalness: 0.35 });
  const warmStoneMat = new THREE.MeshStandardMaterial({ color: 0xd1c5b3, roughness: 0.84, metalness: 0.04 });
  const glassSteelMat = new THREE.MeshStandardMaterial({ color: 0x4b7496, roughness: 0.22, metalness: 0.72 });
  const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x262d38, roughness: 0.45, metalness: 0.7 });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.45, metalness: 0.2 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x7c5b3e, roughness: 0.9, metalness: 0 });
  const flagMat = applyWindSway(
    new THREE.MeshStandardMaterial({ color: 0xe05a3a, roughness: 0.75, side: THREE.DoubleSide }),
    wind,
    0.45,
    0.1,
    3.2
  );

  // Painted helipad texture (crisp concrete pad + yellow circle + H glyph)
  const createHelipadTexture = (): THREE.CanvasTexture => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#252b35';
    ctx.fillRect(0, 0, 256, 256);
    // Dashed safety ring
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 10;
    ctx.setLineDash([22, 14]);
    ctx.beginPath();
    ctx.arc(128, 128, 102, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    // Solid inner ring
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(128, 128, 80, 0, Math.PI * 2);
    ctx.stroke();
    // Crisp H glyph
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(88, 72, 20, 112);
    ctx.fillRect(148, 72, 20, 112);
    ctx.fillRect(88, 118, 80, 20);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  const helipadTex = createHelipadTexture();
  const helipadMat = new THREE.MeshStandardMaterial({
    map: helipadTex,
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0.12,
  });
  const padLightMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
  const helipads: HelipadSurface[] = [];

  const mountHelipadDeck = (
    parent: THREE.Group,
    id: string,
    name: string,
    worldX: number,
    worldZ: number,
    localY: number,
    worldY: number,
    deckSize: number,
    isGround: boolean
  ) => {
    const padGroup = new THREE.Group();
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(deckSize / 2, deckSize / 2 + 0.5, 0.55, 16), darkMetalMat);
    deck.position.y = -0.275;
    const top = new THREE.Mesh(new THREE.CircleGeometry(deckSize / 2 - 0.35, 16), helipadMat);
    top.rotation.x = -Math.PI / 2;
    top.position.y = 0.03;
    padGroup.add(deck, top);

    // 8 perimeter amber landing beacons
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const r = deckSize / 2 - 0.55;
      const light = new THREE.Mesh(new THREE.SphereGeometry(0.28, 6, 6), padLightMat);
      light.position.set(Math.cos(a) * r, 0.28, Math.sin(a) * r);
      padGroup.add(light);
    }

    padGroup.position.y = localY;
    parent.add(padGroup);

    helipads.push({
      id,
      name,
      x: worldX,
      y: worldY,
      z: worldZ,
      radius: deckSize * 0.52,
      isGround,
    });
  };

  const addTower = (
    x: number,
    z: number,
    w: number,
    d: number,
    h: number,
    useGlass: boolean,
    styleColor?: number
  ) => {
    const baseY = getTerrainHeight(x, z);
    const tower = new THREE.Group();
    const matchedPad = DOWNTOWN_HELIPADS.find(
      (p) => !p.isGround && Math.abs(p.x - x) < 1 && Math.abs(p.z - z) < 1
    );
    const mat = useGlass
      ? windowMat
      : new THREE.MeshStandardMaterial({
          map: windowTex,
          color: new THREE.Color(styleColor ?? 0xd4cdc2),
          emissive: 0x262018,
          emissiveIntensity: 0.08,
          roughness: 0.78,
          metalness: 0.12,
        });

    // Primary shaft
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    body.position.y = h / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    tower.add(body);

    // Architectural storefront podium base
    const podium = new THREE.Mesh(new THREE.BoxGeometry(w + 2.2, 5.2, d + 2.2), podiumMat);
    podium.position.y = 2.6;
    tower.add(podium);

    // Crown parapet & mechanical penthouse
    const crown = new THREE.Mesh(new THREE.BoxGeometry(w + 0.8, 1.4, d + 0.8), darkMetalMat);
    crown.position.y = h + 0.7;
    tower.add(crown);

    if (matchedPad) {
      // Mount clear helipad deck centered on roof; move antenna spire to corner so rotors stay clear
      const deckLocalY = h + 1.85;
      mountHelipadDeck(
        tower,
        matchedPad.id,
        matchedPad.name,
        x,
        z,
        deckLocalY,
        baseY + deckLocalY,
        matchedPad.deckSize,
        false
      );
      if (h > 42) {
        const cornerSpire = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.3, 9, 6), darkMetalMat);
        cornerSpire.position.set(w * 0.42, h + 5.6, -d * 0.42);
        tower.add(cornerSpire);
        const beacon = new THREE.Mesh(
          new THREE.SphereGeometry(0.45, 8, 8),
          new THREE.MeshBasicMaterial({ color: 0xff4433 })
        );
        beacon.position.set(w * 0.42, h + 10.3, -d * 0.42);
        tower.add(beacon);
      }
    } else if (h > 42) {
      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.45, 11, 6), darkMetalMat);
      spire.position.y = h + 6.5;
      tower.add(spire);
      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(0.55, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xff4433 })
      );
      beacon.position.y = h + 12.2;
      tower.add(beacon);
    } else {
      const mech = new THREE.Mesh(new THREE.BoxGeometry(w * 0.45, 3.2, d * 0.45), glassSteelMat);
      mech.position.y = h + 2.4;
      tower.add(mech);
    }

    tower.position.set(x, baseY, z);
    group.add(tower);

    colliders.push({
      minX: x - w / 2 - 1.3,
      maxX: x + w / 2 + 1.3,
      minZ: z - d / 2 - 1.3,
      maxZ: z + d / 2 + 1.3,
      maxY: matchedPad ? baseY + h + 1.85 : baseY + h + 2,
    });
  };

  // Mount beachfront ground launchpad for the Skylark Heli & Rooftop Challenge start!
  const groundPad = DOWNTOWN_HELIPADS.find((p) => p.isGround);
  if (groundPad) {
    const gy = Math.max(WATER_LEVEL + 0.5, getTerrainHeight(groundPad.x, groundPad.z)) + 0.25;
    const gPadContainer = new THREE.Group();
    gPadContainer.position.set(groundPad.x, 0, groundPad.z);
    mountHelipadDeck(gPadContainer, groundPad.id, groundPad.name, groundPad.x, groundPad.z, gy, gy, groundPad.deckSize, true);
    group.add(gPadContainer);
  }

  // --- Downtown Skyline Grid (framed clear of Meridian Ave x=0 and Solstice Blvd z=-32) ---
  const skylineSpecs: Array<[number, number, number, number, number, boolean, number?]> = [
    // Tall signature glass towers
    [-34, -72, 22, 20, 74, true],
    [36, -74, 24, 22, 86, true],
    [-68, -76, 20, 20, 56, true],
    [72, -78, 21, 19, 62, true],
    [-36, -112, 20, 18, 48, true],
    [38, -110, 22, 18, 52, true],
    [-82, -112, 18, 18, 34, false, 0xcabfb0],
    [82, -112, 18, 18, 38, false, 0xbec6cd],
    // Midtown plaza storefronts & hotels flanking avenue
    [-34, 4, 22, 18, 30, true],
    [34, 2, 24, 18, 26, false, 0xd8cec0],
    [-74, 2, 22, 20, 22, false, 0xc6baa8],
    [76, 4, 20, 20, 28, true],
    [-106, -54, 18, 18, 24, false, 0xcbd0d4],
    [110, -56, 18, 18, 26, true],
    // Luxury beachfront condos along boardwalk
    [-68, 72, 20, 14, 16, false, 0xe8dfd1],
    [-32, 72, 18, 14, 14, false, 0xe2d6c5],
    [36, 76, 18, 14, 15, false, 0xddd4c8],
  ];
  for (const s of skylineSpecs) addTower(...s);

  // --- Harbor Marina Docks & Piers ---
  const pierY = WATER_LEVEL + 1.5;
  const dockMain = new THREE.Mesh(new THREE.BoxGeometry(58, 1.2, 8), woodMat);
  dockMain.position.set(-148, pierY, 178);
  group.add(dockMain);

  for (let i = -20; i <= 20; i += 14) {
    const finger = new THREE.Mesh(new THREE.BoxGeometry(4, 1.0, 22), woodMat);
    finger.position.set(-148 + i, pierY - 0.1, 192);
    group.add(finger);
    // Pilings
    const pile = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, 9, 6), woodMat);
    pile.position.set(-148 + i, pierY - 4.0, 202);
    group.add(pile);
  }

  // Shipping containers at harbor yard
  const contColors = [0xb91c1c, 0x1d4ed8, 0xd97706, 0x047857];
  for (let i = 0; i < 6; i++) {
    const cMat = new THREE.MeshStandardMaterial({
      color: contColors[i % contColors.length],
      roughness: 0.72,
      metalness: 0.28,
    });
    const cont = new THREE.Mesh(new THREE.BoxGeometry(11, 3.2, 3.4), cMat);
    cont.position.set(-125 - (i % 3) * 13, getTerrainHeight(-125 - (i % 3) * 13, 150) + 1.6, 148 + Math.floor(i / 3) * 5);
    group.add(cont);
  }

  // --- Beacon Island Lighthouse ---
  const lhX = -255;
  const lhZ = 245;
  const lhY = getTerrainHeight(lhX, lhZ);
  const lhGroup = new THREE.Group();
  const lhTower = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 4.1, 24, 12), warmStoneMat);
  lhTower.position.y = 12;
  const lhStripe = new THREE.Mesh(new THREE.CylinderGeometry(2.85, 3.35, 6.2, 12), new THREE.MeshStandardMaterial({ color: 0xc23b2b, roughness: 0.7 }));
  lhStripe.position.y = 14;
  const lhCap = new THREE.Mesh(new THREE.ConeGeometry(3.2, 4, 10), darkMetalMat);
  lhCap.position.y = 26.8;
  const lhGlass = new THREE.Mesh(
    new THREE.CylinderGeometry(2.1, 2.1, 3.2, 10),
    new THREE.MeshBasicMaterial({ color: 0xfff5c0 })
  );
  lhGlass.position.y = 24.4;
  const beamGeo = new THREE.ConeGeometry(8, 72, 12, 1, true);
  beamGeo.rotateZ(-Math.PI / 2);
  beamGeo.translate(36, 0, 0);
  const lighthouseBeam = new THREE.Mesh(
    beamGeo,
    new THREE.MeshBasicMaterial({
      color: 0xfff3b0,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  lighthouseBeam.position.y = 24.4;
  lhGroup.add(lhTower, lhStripe, lhGlass, lhCap, lighthouseBeam);
  lhGroup.position.set(lhX, lhY, lhZ);
  group.add(lhGroup);

  // --- Mesa Airfield Runway, Hangar & Control Tower ---
  const airY = 9.68;
  const runway = new THREE.Mesh(
    new THREE.PlaneGeometry(165, 28),
    new THREE.MeshStandardMaterial({ map: createRunwayTexture(), color: 0xffffff, roughness: 0.85 })
  );
  runway.rotation.x = -Math.PI / 2;
  runway.position.set(270, airY, 66);
  runway.receiveShadow = true;
  group.add(runway);

  // Hangar
  const hangar = new THREE.Group();
  const hangarBody = new THREE.Mesh(new THREE.BoxGeometry(32, 11, 20), concreteMat);
  hangarBody.position.y = 5.5;
  const hangarRoof = new THREE.Mesh(new THREE.CylinderGeometry(10.5, 10.5, 32.6, 12, 1, false, 0, Math.PI), darkMetalMat);
  hangarRoof.rotation.z = Math.PI / 2;
  hangarRoof.rotation.x = -Math.PI / 2;
  hangarRoof.position.y = 11;
  hangar.add(hangarBody, hangarRoof);
  hangar.position.set(250, airY - 0.1, 42);
  group.add(hangar);

  // Control Tower
  const atc = new THREE.Group();
  const atcShaft = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 3.8, 22, 8), warmStoneMat);
  atcShaft.position.y = 11;
  const atcCab = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 4.4, 4.6, 8), glassSteelMat);
  atcCab.position.y = 23.5;
  const atcRoof = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 6.8, 0.9, 8), darkMetalMat);
  atcRoof.position.y = 26.2;
  atc.add(atcShaft, atcCab, atcRoof);
  atc.position.set(296, airY - 0.1, 42);
  group.add(atc);

  // Wind flags along beach promenade & airfield
  const flagLocations: Array<[number, number]> = [
    [-42, 86],
    [-12, 86],
    [18, 86],
    [225, 48],
    [325, 48],
  ];
  for (const [fx, fz] of flagLocations) {
    const fy = getTerrainHeight(fx, fz);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 8.5, 6), darkMetalMat);
    pole.position.set(fx, fy + 4.25, fz);
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 1.5, 6, 1), flagMat);
    cloth.position.set(fx + 1.4, fy + 7.6, fz);
    group.add(pole, cloth);
  }

  // --- Alpine Summit Observation Tower ---
  const sumX = -35;
  const sumZ = -265;
  const sumY = getTerrainHeight(sumX, sumZ);
  const obs = new THREE.Group();
  const obsLegs = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 5.2, 16, 4), darkMetalMat);
  obsLegs.position.y = 8;
  const obsDeck = new THREE.Mesh(new THREE.BoxGeometry(9, 1.2, 9), accentMat);
  obsDeck.position.y = 16.5;
  const obsMast = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.3, 14, 6), darkMetalMat);
  obsMast.position.y = 24;
  obs.add(obsLegs, obsDeck, obsMast);
  obs.position.set(sumX, sumY - 1, sumZ);
  group.add(obs);

  // --- Boardwalk Pier & Giant Rotating Ferris Wheel (Solstice Pier) ---
  const pierX = -55;
  const pierZ = 165;
  const pierBaseY = WATER_LEVEL + 2.1;
  const boardwalk = new THREE.Mesh(new THREE.BoxGeometry(16, 1.3, 126), woodMat);
  boardwalk.position.set(pierX, pierBaseY, pierZ - 26);
  group.add(boardwalk);
  for (let pz = pierZ - 76; pz <= pierZ + 32; pz += 18) {
    for (const sx of [-6, 6]) {
      const pil = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 12, 6), woodMat);
      pil.position.set(pierX + sx, pierBaseY - 5.5, pz);
      group.add(pil);
    }
  }
  const wheelGroup = new THREE.Group();
  const wheelFrame = new THREE.Mesh(new THREE.TorusGeometry(19, 0.75, 8, 28), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35, metalness: 0.45 }));
  const wheelInner = new THREE.Mesh(new THREE.TorusGeometry(13, 0.35, 6, 20), accentMat);
  wheelGroup.add(wheelFrame, wheelInner);
  const gondolaColors = [0xef4444, 0xf59e0b, 0x3b82f6, 0x10b981, 0xec4899, 0x8b5cf6];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 38, 6), darkMetalMat);
    spoke.rotation.z = a;
    wheelGroup.add(spoke);
    const car = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 2.2, 2.6),
      new THREE.MeshBasicMaterial({ color: gondolaColors[i % gondolaColors.length] })
    );
    car.position.set(Math.cos(a) * 19, Math.sin(a) * 19, 0);
    wheelGroup.add(car);
  }
  wheelGroup.position.set(pierX, pierBaseY + 23.5, pierZ + 12);
  wheelGroup.rotation.y = 0.18;
  group.add(wheelGroup);
  for (const offsetZ of [-4.2, 4.2]) {
    const legA = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.7, 26, 6), darkMetalMat);
    legA.position.set(pierX, pierBaseY + 12, pierZ + 12 + offsetZ * 1.4);
    legA.rotation.x = offsetZ > 0 ? 0.25 : -0.25;
    group.add(legA);
  }

  // --- Solstice International Speedway (Grandstand, Pit Lane, Checkered Start Gantry) ---
  const rwY = 7.68;
  const grandstandMat = new THREE.MeshStandardMaterial({ map: createGrandstandTexture(), color: 0xffffff, roughness: 0.72, metalness: 0.2 });
  const grandstand = new THREE.Mesh(new THREE.BoxGeometry(92, 16, 22), grandstandMat);
  grandstand.position.set(680, rwY + 8, 306);
  const standRoof = new THREE.Mesh(new THREE.BoxGeometry(96, 1.4, 28), darkMetalMat);
  standRoof.position.set(680, rwY + 16.5, 309);
  const standStripe = new THREE.Mesh(new THREE.BoxGeometry(92.4, 1.6, 22.4), accentMat);
  standStripe.position.set(680, rwY + 14.5, 306);
  group.add(grandstand, standRoof, standStripe);
  const pitBodyMat = new THREE.MeshStandardMaterial({ map: createPodiumTexture(), color: 0xd1d5db, roughness: 0.65, metalness: 0.22 });
  const pitRoofMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.45 });
  for (let i = 0; i < 4; i++) {
    const pit = new THREE.Mesh(new THREE.BoxGeometry(16, 6.5, 11), pitBodyMat);
    pit.position.set(632 + i * 30, rwY + 3.25, 372);
    const pitRoof = new THREE.Mesh(new THREE.BoxGeometry(16.8, 0.8, 11.8), pitRoofMat);
    pitRoof.position.set(632 + i * 30, rwY + 6.9, 372);
    group.add(pit, pitRoof);
  }
  // Start/finish gantry spanning backstretch with checkered banner
  const gantryMat = new THREE.MeshBasicMaterial({ map: createCheckeredBannerTexture(), color: 0xffffff });
  const gLeft = new THREE.Mesh(new THREE.BoxGeometry(1.4, 14, 1.4), darkMetalMat);
  gLeft.position.set(680, rwY + 7, 330);
  const gRight = gLeft.clone();
  gRight.position.set(680, rwY + 7, 354);
  const gTop = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.4, 26), gantryMat);
  gTop.position.set(680, rwY + 13.5, 342);
  group.add(gLeft, gRight, gTop);

  // --- Redrock Canyon Natural Sandstone Arches ---
  const redrockMat = new THREE.MeshStandardMaterial({ color: 0x9c4d30, roughness: 0.94, metalness: 0.02 });
  const archSpecs: Array<[number, number, number, number, number]> = [
    [520, -40, 26, 22, 0.35],
    [680, -135, 32, 28, 0.65],
    [890, -120, 30, 24, -0.45],
  ];
  for (const [ax, az, span, height, rot] of archSpecs) {
    const ay = getTerrainHeight(ax, az);
    const arch = new THREE.Group();
    const pillarL = new THREE.Mesh(new THREE.BoxGeometry(9, height, 11), redrockMat);
    pillarL.position.set(-span / 2, height / 2, 0);
    const pillarR = new THREE.Mesh(new THREE.BoxGeometry(9, height, 11), redrockMat);
    pillarR.position.set(span / 2, height / 2, 0);
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(span + 10, 7.5, 11.5), redrockMat);
    bridge.position.y = height - 1.5;
    arch.add(pillarL, pillarR, bridge);
    arch.position.set(ax, ay - 2, az);
    arch.rotation.y = rot;
    group.add(arch);
  }

  // --- Renewable Wind Turbine Ridge (animated spinning rotors visible for kilometers!) ---
  const turbineBlades: THREE.Group[] = [];
  const turbineCoords: Array<[number, number]> = [
    [940, -180],
    [980, -100],
    [1010, -15],
    [985, 90],
    [940, 185],
    [450, -560],
    [380, -610],
    [290, -650],
    [-460, -480],
  ];
  const whiteMetal = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.38, metalness: 0.35 });
  for (const [tx, tz] of turbineCoords) {
    const ty = getTerrainHeight(tx, tz);
    if (ty < WATER_LEVEL + 1) continue;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 1.35, 38, 8), whiteMetal);
    pole.position.set(tx, ty + 19, tz);
    const hub = new THREE.Group();
    hub.position.set(tx, ty + 38, tz + 1.1);
    for (let b = 0; b < 3; b++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(1.1, 14, 0.35), whiteMetal);
      blade.position.y = 7;
      const pivot = new THREE.Group();
      pivot.rotation.z = (b / 3) * Math.PI * 2;
      pivot.add(blade);
      hub.add(pivot);
    }
    group.add(pole, hub);
    turbineBlades.push(hub);
  }

  // --- Desert Solar Panel Array ---
  const solarMat = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.18, metalness: 0.8 });
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 6; col++) {
      const sx = 865 + col * 15;
      const sz = -10 + row * 18;
      const sy = getTerrainHeight(sx, sz);
      const panel = new THREE.Mesh(new THREE.BoxGeometry(11, 0.35, 7), solarMat);
      panel.position.set(sx, sy + 2.2, sz);
      panel.rotation.x = 0.42;
      group.add(panel);
    }
  }

  // --- Port Verde Industrial Cargo Cranes & Fuel Silos ---
  const craneMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.55, metalness: 0.45 });
  for (let c = 0; c < 3; c++) {
    const cx = 340 + c * 62;
    const cz = 895;
    const cy = Math.max(WATER_LEVEL + 3.8, getTerrainHeight(cx, cz));
    const frame = new THREE.Mesh(new THREE.BoxGeometry(8, 28, 10), craneMat);
    frame.position.set(cx, cy + 14, cz);
    const boom = new THREE.Mesh(new THREE.BoxGeometry(4, 2.8, 38), craneMat);
    boom.position.set(cx, cy + 25, cz + 12);
    group.add(frame, boom);
  }
  for (let s = 0; s < 4; s++) {
    const sx = 315 + (s % 2) * 28;
    const sz = 795 + Math.floor(s / 2) * 28;
    const sy = Math.max(WATER_LEVEL + 3.8, getTerrainHeight(sx, sz));
    const silo = new THREE.Mesh(new THREE.CylinderGeometry(10, 10, 18, 14), whiteMetal);
    silo.position.set(sx, sy + 9, sz);
    group.add(silo);
  }

  // --- 5 Satellite Towns / Villages (Canyon Springs, Timberline, Alpine Ski Village, Westshore, Sunset Island) ---
  const roadDefsForClearance = buildRoadDefs();
  const desertFacadeMat = new THREE.MeshStandardMaterial({ map: createVillageFacadeTexture('desert'), color: 0xffffff, roughness: 0.82 });
  const alpineFacadeMat = new THREE.MeshStandardMaterial({ map: createVillageFacadeTexture('alpine'), color: 0xffffff, roughness: 0.86 });
  const coastalFacadeMat = new THREE.MeshStandardMaterial({ map: createVillageFacadeTexture('coastal'), color: 0xffffff, roughness: 0.78 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.72 });
  const desertRoofMat = new THREE.MeshStandardMaterial({ color: 0x8b4a2e, roughness: 0.84 });
  const alpineRoofMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.9 });
  const townCenters: Array<{ cx: number; cz: number; style: 'desert' | 'alpine' | 'coastal'; count: number }> = [
    { cx: 780, cz: -240, style: 'desert', count: 14 },
    { cx: -680, cz: -520, style: 'alpine', count: 14 },
    { cx: -180, cz: -680, style: 'alpine', count: 16 },
    { cx: -780, cz: 240, style: 'coastal', count: 14 },
    { cx: -740, cz: 680, style: 'coastal', count: 12 },
  ];
  const townRng = createRng(7711);
  for (const town of townCenters) {
    for (let i = 0; i < town.count; i++) {
      const a = (i / town.count) * Math.PI * 2 + townRng() * 0.3;
      const rad = 36 + townRng() * 54;
      const bx = town.cx + Math.cos(a) * rad;
      const bz = town.cz + Math.sin(a) * rad;
      const by = getTerrainHeight(bx, bz);
      if (by < WATER_LEVEL + 1.2) continue;
      const bw = 9 + townRng() * 7;
      const bd = 9 + townRng() * 6;
      const roadCheck = queryDistanceToRoads(roadDefsForClearance, bx, bz);
      if (roadCheck.road && roadCheck.dist < roadCheck.road.width * 0.65 + Math.max(bw, bd) * 0.7 + 4) {
        continue;
      }
      const bh = town.style === 'alpine' ? 8 + townRng() * 9 : 7 + townRng() * 11;
      const bMat = town.style === 'alpine' ? alpineFacadeMat : town.style === 'desert' ? desertFacadeMat : coastalFacadeMat;
      const bldg = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), bMat);
      bldg.position.set(bx, by + bh / 2 - 0.5, bz);
      const rMat = town.style === 'alpine' ? alpineRoofMat : town.style === 'desert' ? desertRoofMat : roofMat;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(bw, bd) * 0.76, 4.2, 4), rMat);
      roof.position.set(bx, by + bh + 1.6, bz);
      roof.rotation.y = Math.PI / 4;
      group.add(bldg, roof);
    }
  }

  // --- 12 Glowing Stunt Jump Ramps ---
  const rampBodyMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65, metalness: 0.35 });
  const rampGlowMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
  for (const r of STUNT_RAMPS) {
    const ry = Math.max(WATER_LEVEL + 0.5, getTerrainHeight(r.x, r.z));
    const rg = new THREE.Group();
    // Sloped wedge deck approximated cleanly by angled slab + support frame
    const slopeLen = Math.hypot(r.length, r.height);
    const angle = Math.atan2(r.height, r.length);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(r.width, 0.55, slopeLen), rampBodyMat);
    deck.position.set(0, r.height / 2, 0);
    deck.rotation.x = -angle;
    const stripeL = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.7, slopeLen), rampGlowMat);
    stripeL.position.set(-r.width / 2 + 0.25, r.height / 2 + 0.15, 0);
    stripeL.rotation.x = -angle;
    const stripeR = stripeL.clone();
    stripeR.position.x = r.width / 2 - 0.25;
    const lip = new THREE.Mesh(new THREE.BoxGeometry(r.width, 0.35, 0.8), new THREE.MeshBasicMaterial({ color: 0xfef08a }));
    lip.position.set(0, r.height + 0.1, r.length / 2 - 0.2);
    rg.add(deck, stripeL, stripeR, lip);
    rg.position.set(r.x, ry - 0.2, r.z);
    rg.rotation.y = r.heading;
    group.add(rg);
  }

  // --- 8 Highway Speed Trap Radar Gantries ---
  const trapGlowMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  for (const t of SPEED_TRAPS) {
    const ty = Math.max(WATER_LEVEL + 2.5, getTerrainHeight(t.x, t.z));
    const tg = new THREE.Group();
    const pL = new THREE.Mesh(new THREE.BoxGeometry(0.8, 9.5, 0.8), darkMetalMat);
    pL.position.set(-t.width / 2, 4.75, 0);
    const pR = pL.clone();
    pR.position.x = t.width / 2;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(t.width + 1.2, 0.9, 0.9), darkMetalMat);
    bar.position.y = 9.3;
    const strip = new THREE.Mesh(new THREE.BoxGeometry(t.width - 1.0, 0.35, 1.05), trapGlowMat);
    strip.position.y = 9.3;
    tg.add(pL, pR, bar, strip);
    tg.position.set(t.x, ty, t.z);
    tg.rotation.y = t.heading;
    group.add(tg);
  }

  // --- Property Markers (subtle warm amber posts) ---
  for (const prop of PROPERTIES) {
    const py = Math.max(WATER_LEVEL + 0.5, getTerrainHeight(prop.x, prop.z));
    const marker = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.28, 6.5, 8),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.78 })
    );
    marker.position.set(prop.x, py + 3.25, prop.z);
    group.add(marker);
  }

  // --- 24 Collectible Cash Stashes across every district ---
  const stashCoords: Array<[number, number]> = [
    [12, 34],
    [-68, 86],
    [162, -24],
    [120, -172],
    [-148, 178],
    [262, 66],
    [-255, 232],
    [-35, -260],
    [-55, 195],
    [420, 860],
    [680, 420],
    [520, -40],
    [780, -240],
    [960, 60],
    [940, -180],
    [340, -690],
    [-180, -680],
    [-680, -520],
    [-680, -180],
    [-780, 240],
    [-740, 680],
    [-765, 455],
    [80, 1080],
    [165, 380],
  ];
  const stashes: StashItem[] = stashCoords.map(([sx, sz], i) => {
    const sy = Math.max(WATER_LEVEL + 1.2, getTerrainHeight(sx, sz)) + 1.4;
    const sGroup = new THREE.Group();
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.75, 0),
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xd97706,
        emissiveIntensity: 0.7,
        roughness: 0.25,
        metalness: 0.85,
      })
    );
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.15, 0.08, 6, 16),
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    );
    ring.rotation.x = Math.PI / 2;
    sGroup.add(core, ring);
    sGroup.position.set(sx, sy, sz);
    group.add(sGroup);
    return { id: `stash_${i}`, x: sx, y: sy, z: sz, collected: false, mesh: sGroup };
  });

  const updateNightLights = (nightFactor: number, elapsed: number) => {
    windowMat.emissiveIntensity = 0.14 + nightFactor * 1.1;
    lighthouseBeam.rotation.y = elapsed * 0.65;
    (lighthouseBeam.material as THREE.MeshBasicMaterial).opacity = 0.07 + nightFactor * 0.22;
    // Rotate giant Ferris wheel & wind turbines continuously across the skyline
    wheelGroup.rotation.z = elapsed * 0.18;
    for (let i = 0; i < turbineBlades.length; i++) {
      turbineBlades[i].rotation.z = elapsed * (0.95 + (i % 3) * 0.15) + i;
    }
    // Pulse helipad amber beacons subtly for clear aerial approach visibility
    const pulse = 0.72 + Math.sin(elapsed * 4.2) * 0.28;
    padLightMat.color.setRGB(1.0 * pulse, (0.72 + nightFactor * 0.12) * pulse, 0.15 * pulse);
    for (const s of stashes) {
      if (!s.collected) {
        s.mesh.rotation.y = elapsed * 1.8;
        s.mesh.position.y = s.y + Math.sin(elapsed * 2.4 + s.x) * 0.24;
      }
    }
  };

  return { group, colliders, helipads, stashes, windowMat, lighthouseBeam, updateNightLights };
}
