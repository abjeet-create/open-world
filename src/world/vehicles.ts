import * as THREE from 'three';
import { VehicleCategory, VehicleConfig } from './types';

export interface VehicleEntity {
  id: string;
  config: VehicleConfig;
  mesh: THREE.Group;
  bodyPaintMats: THREE.MeshPhysicalMaterial[];
  wheels: THREE.Object3D[];
  rotorMain?: THREE.Object3D;
  rotorTail?: THREE.Object3D;
  lightbarRed?: THREE.MeshBasicMaterial;
  lightbarBlue?: THREE.MeshBasicMaterial;
  headlights: THREE.MeshBasicMaterial;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  heading: number;
  pitch: number;
  roll: number;
  speed: number;
  steerAngle: number;
  fuel: number;
  health: number;
  isAI?: boolean;
  isPolice?: boolean;
  aiRoadIdx?: number;
  aiT?: number;
}

/**
 * Builds composite 6-12 part PBR THREE.Group vehicle meshes across all categories
 * (sports car, SUV, police interceptor, helicopter, jet, speedboat, yacht).
 */
export function buildVehicleMesh(category: VehicleCategory, paintHex: string): {
  group: THREE.Group;
  bodyPaintMats: THREE.MeshPhysicalMaterial[];
  wheels: THREE.Object3D[];
  rotorMain?: THREE.Object3D;
  rotorTail?: THREE.Object3D;
  lightbarRed?: THREE.MeshBasicMaterial;
  lightbarBlue?: THREE.MeshBasicMaterial;
  headlights: THREE.MeshBasicMaterial;
} {
  const group = new THREE.Group();
  const bodyPaintMats: THREE.MeshPhysicalMaterial[] = [];
  const wheels: THREE.Object3D[] = [];

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(paintHex),
    metalness: 0.65,
    roughness: 0.24,
    clearcoat: 1.0,
    clearcoatRoughness: 0.1,
  });
  bodyPaintMats.push(paintMat);

  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x162230,
    roughness: 0.1,
    metalness: 0.85,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.92, metalness: 0.05 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.25, metalness: 0.9 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x262d38, roughness: 0.55, metalness: 0.45 });
  const headlights = new THREE.MeshBasicMaterial({ color: 0xfff5d6 });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xdc2626 });

  let rotorMain: THREE.Object3D | undefined;
  let rotorTail: THREE.Object3D | undefined;
  let lightbarRed: THREE.MeshBasicMaterial | undefined;
  let lightbarBlue: THREE.MeshBasicMaterial | undefined;

  const makeWheel = (wx: number, wy: number, wz: number, radius = 0.42) => {
    const wg = new THREE.Group();
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.34, 14), tireMat);
    tire.rotation.z = Math.PI / 2;
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.6, radius * 0.6, 0.36, 10), rimMat);
    rim.rotation.z = Math.PI / 2;
    wg.add(tire, rim);
    wg.position.set(wx, wy, wz);
    group.add(wg);
    wheels.push(wg);
  };

  // Soft contact shadow disc (skip on flying aircraft so it never floats in mid-air)
  if (category !== 'helicopter' && category !== 'jet') {
    const shadowDisc = new THREE.Mesh(
      new THREE.CircleGeometry(category === 'yacht' ? 5.2 : 2.8, 16),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.34, depthWrite: false })
    );
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.05;
    group.add(shadowDisc);
  }

  if (category === 'car' || category === 'suv' || category === 'police') {
    const isSuv = category === 'suv';
    const len = isSuv ? 4.8 : 4.55;
    const w = isSuv ? 2.08 : 2.02;
    const chassisH = isSuv ? 0.85 : 0.62;
    const cabinH = isSuv ? 0.78 : 0.56;
    const wheelR = isSuv ? 0.48 : 0.38;

    // Lower chassis
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, chassisH, len), paintMat);
    body.position.y = wheelR + chassisH * 0.48;
    body.castShadow = true;
    group.add(body);

    // Cabin greenhouse
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(w * 0.86, cabinH, isSuv ? len * 0.66 : len * 0.46),
      glassMat
    );
    cabin.position.set(0, wheelR + chassisH + cabinH * 0.42, isSuv ? -0.35 : -0.18);
    group.add(cabin);

    // Roof cap
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(w * 0.82, 0.14, isSuv ? len * 0.62 : len * 0.38),
      category === 'police' ? new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.3 }) : paintMat
    );
    roof.position.set(0, wheelR + chassisH + cabinH * 0.88, isSuv ? -0.35 : -0.18);
    group.add(roof);

    // Rear spoiler on sports car
    if (category === 'car') {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(w * 0.92, 0.08, 0.36), trimMat);
      wing.position.set(0, wheelR + chassisH + 0.36, -len * 0.44);
      group.add(wing);
    }

    // Bumpers & splitter
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(w * 1.02, 0.22, 0.22), trimMat);
    bumper.position.set(0, wheelR + 0.14, len * 0.49);
    const rearBumper = bumper.clone();
    rearBumper.position.z = -len * 0.49;
    group.add(bumper, rearBumper);

    // Headlights & Taillights
    const hlL = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.12), headlights);
    hlL.position.set(-w * 0.34, wheelR + chassisH * 0.56, len * 0.5);
    const hlR = hlL.clone();
    hlR.position.x = w * 0.34;
    const tlL = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.14, 0.1), tailMat);
    tlL.position.set(-w * 0.3, wheelR + chassisH * 0.6, -len * 0.5);
    const tlR = tlL.clone();
    tlR.position.x = w * 0.3;
    group.add(hlL, hlR, tlL, tlR);

    // Police lightbar
    if (category === 'police') {
      lightbarRed = new THREE.MeshBasicMaterial({ color: 0xff2222 });
      lightbarBlue = new THREE.MeshBasicMaterial({ color: 0x2563eb });
      const barBase = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.12, 0.28), trimMat);
      barBase.position.set(0, wheelR + chassisH + cabinH * 0.98, -0.05);
      const redPod = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.14, 0.24), lightbarRed);
      redPod.position.set(-0.32, wheelR + chassisH + cabinH * 1.06, -0.05);
      const bluePod = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.14, 0.24), lightbarBlue);
      bluePod.position.set(0.32, wheelR + chassisH + cabinH * 1.06, -0.05);
      group.add(barBase, redPod, bluePod);
    }

    makeWheel(-w * 0.49, wheelR, len * 0.31, wheelR);
    makeWheel(w * 0.49, wheelR, len * 0.31, wheelR);
    makeWheel(-w * 0.49, wheelR, -len * 0.31, wheelR);
    makeWheel(w * 0.49, wheelR, -len * 0.31, wheelR);
  } else if (category === 'helicopter') {
    const fuse = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.85, 4.4), paintMat);
    fuse.position.set(0, 1.85, 0.4);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(1.05, 12, 10), glassMat);
    nose.scale.set(0.95, 0.82, 1.15);
    nose.position.set(0, 1.8, 2.5);
    const tailBoom = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.65, 5.2), paintMat);
    tailBoom.position.set(0, 2.0, -4.0);
    const tailFin = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.9, 1.1), trimMat);
    tailFin.position.set(0, 2.8, -6.3);
    // Landing skids
    for (const sx of [-1.1, 1.1]) {
      const skid = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 4.6, 8), trimMat);
      skid.rotation.x = Math.PI / 2;
      skid.position.set(sx, 0.12, 0.4);
      const strut1 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.9, 0.12), trimMat);
      strut1.position.set(sx * 0.85, 0.6, 1.4);
      const strut2 = strut1.clone();
      strut2.position.z = -0.7;
      group.add(skid, strut1, strut2);
    }
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.85, 8), rimMat);
    mast.position.set(0, 3.1, 0.2);

    rotorMain = new THREE.Group();
    const blade1 = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.06, 0.34), trimMat);
    const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.06, 10.5), trimMat);
    rotorMain.add(blade1, blade2);
    rotorMain.position.set(0, 3.5, 0.2);

    rotorTail = new THREE.Group();
    const tb = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.7, 0.18), trimMat);
    rotorTail.add(tb);
    rotorTail.position.set(0.24, 3.2, -6.4);

    group.add(fuse, nose, tailBoom, tailFin, mast, rotorMain, rotorTail);
  } else if (category === 'jet') {
    const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.92, 10.5, 14), paintMat);
    fuse.rotation.x = Math.PI / 2;
    fuse.position.set(0, 1.7, 0);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.85, 2.8, 14), paintMat);
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, 1.7, 6.65);
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.65, 2.1), glassMat);
    canopy.position.set(0, 2.35, 3.6);
    const wings = new THREE.Mesh(new THREE.BoxGeometry(13.2, 0.16, 2.4), paintMat);
    wings.position.set(0, 1.45, -0.4);
    const tailV = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.8, 2.2), trimMat);
    tailV.position.set(0, 2.9, -4.6);
    const tailH = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.14, 1.25), paintMat);
    tailH.position.set(0, 3.8, -4.8);
    for (const ex of [-1.45, 1.45]) {
      const eng = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 2.3, 12), rimMat);
      eng.rotation.x = Math.PI / 2;
      eng.position.set(ex, 1.6, -2.5);
      group.add(eng);
    }
    makeWheel(0, 0.35, 4.2, 0.34);
    makeWheel(-1.8, 0.35, -0.8, 0.36);
    makeWheel(1.8, 0.35, -0.8, 0.36);
    group.add(fuse, nose, canopy, wings, tailV, tailH);
  } else if (category === 'boat' || category === 'yacht') {
    const isYacht = category === 'yacht';
    const len = isYacht ? 13.5 : 7.2;
    const w = isYacht ? 4.1 : 2.5;
    const hull = new THREE.Mesh(new THREE.BoxGeometry(w, isYacht ? 1.8 : 0.95, len), paintMat);
    hull.position.set(0, isYacht ? 0.6 : 0.25, 0);
    const bow = new THREE.Mesh(new THREE.ConeGeometry(w * 0.56, len * 0.36, 4), paintMat);
    bow.rotation.x = Math.PI / 2;
    bow.rotation.z = Math.PI / 4;
    bow.scale.set(1.2, 1.0, isYacht ? 0.62 : 0.48);
    bow.position.set(0, isYacht ? 0.65 : 0.3, len * 0.62);
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(w * 0.88, 0.14, len * 0.9),
      new THREE.MeshStandardMaterial({ color: isYacht ? 0x9b744f : 0xe2e8f0, roughness: 0.72 })
    );
    deck.position.set(0, isYacht ? 1.54 : 0.74, -0.2);
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(w * 0.68, isYacht ? 1.9 : 0.85, len * 0.46),
      isYacht ? new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.25 }) : glassMat
    );
    cabin.position.set(0, isYacht ? 2.5 : 1.15, isYacht ? -0.4 : 0.1);
    group.add(hull, bow, deck, cabin);
    if (isYacht) {
      const glassStrip = new THREE.Mesh(new THREE.BoxGeometry(w * 0.7, 0.58, len * 0.42), glassMat);
      glassStrip.position.set(0, 2.75, -0.35);
      const upperDeck = new THREE.Mesh(new THREE.BoxGeometry(w * 0.56, 0.22, len * 0.36), trimMat);
      upperDeck.position.set(0, 3.6, -0.55);
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(w * 0.48, 0.9, 2.2), glassMat);
      bridge.position.set(0, 4.1, 0.25);
      group.add(glassStrip, upperDeck, bridge);
    }
  }

  return { group, bodyPaintMats, wheels, rotorMain, rotorTail, lightbarRed, lightbarBlue, headlights };
}

/** Builds the autonomous Solstice Express train consisting of locomotive + 3 passenger coaches */
export function buildTrainCars(): THREE.Group[] {
  const cars: THREE.Group[] = [];
  const locoMat = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.35, metalness: 0.55 });
  const coachMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.4 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.4 });
  const winMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, emissive: 0xd97706, emissiveIntensity: 0.35, roughness: 0.2 });

  for (let i = 0; i < 4; i++) {
    const car = new THREE.Group();
    const isLoco = i === 0;
    const body = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.4, 14.2), isLoco ? locoMat : coachMat);
    body.position.y = 2.1;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(3.26, 0.55, 14.3), stripeMat);
    stripe.position.y = 1.6;
    const windows = new THREE.Mesh(new THREE.BoxGeometry(3.28, 0.9, 11.4), winMat);
    windows.position.y = 2.8;
    const bogie = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.7, 12.2), new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.8 }));
    bogie.position.y = 0.45;
    car.add(body, stripe, windows, bogie);
    if (isLoco) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 8), new THREE.MeshBasicMaterial({ color: 0xfff5c0 }));
      lamp.position.set(0, 2.5, 7.2);
      car.add(lamp);
    }
    cars.push(car);
  }
  return cars;
}
