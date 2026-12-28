import * as THREE from 'three';

export interface TwoBoneIKResult {
  hipAngle: number; // flexion angle in radians (+ bends forward)
  kneeAngle: number; // flexion angle in radians (+ bends backward)
  reachableDist: number;
}

/**
 * Pure analytical 2-bone planar Inverse Kinematics solver using the law of cosines.
 * Given a hip-to-foot target vector (forward dy, vertical dz) and bone lengths
 * (upperLen = femur, lowerLen = tibia), computes smooth hip and knee joint angles.
 */
export function solveTwoBoneIK(
  targetForward: number,
  targetDown: number,
  upperLen: number,
  lowerLen: number
): TwoBoneIKResult {
  const maxReach = (upperLen + lowerLen) * 0.992;
  const minReach = Math.max(0.05, Math.abs(upperLen - lowerLen) + 0.02);
  const rawDist = Math.hypot(targetForward, targetDown);
  const d = Math.max(minReach, Math.min(maxReach, rawDist));

  // Angle of target line from straight down
  const baseAngle = Math.atan2(targetForward, Math.max(0.001, targetDown));

  // Law of cosines for hip offset and knee bend
  const cosHip = Math.max(
    -1,
    Math.min(1, (upperLen * upperLen + d * d - lowerLen * lowerLen) / (2 * upperLen * d))
  );
  const hipOffset = Math.acos(cosHip);

  const cosKnee = Math.max(
    -1,
    Math.min(1, (upperLen * upperLen + lowerLen * lowerLen - d * d) / (2 * upperLen * lowerLen))
  );
  const kneeBend = Math.PI - Math.acos(cosKnee);

  return {
    hipAngle: baseAngle + hipOffset,
    kneeAngle: -kneeBend,
    reachableDist: d,
  };
}

export interface PlayerRig {
  root: THREE.Group;
  pelvis: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  parachuteCanopy: THREE.Group;
  ikDebugLeft: THREE.Mesh;
  ikDebugRight: THREE.Mesh;
  updatePose: (params: {
    dt: number;
    speed: number;
    isGrounded: boolean;
    isSwimming: boolean;
    isParachuting: boolean;
    isCrouching: boolean;
    gaitPhase: number;
    leftFootGroundOffset: number;
    rightFootGroundOffset: number;
    ikDebug: boolean;
  }) => { leftFootY: number; rightFootY: number };
}

/**
 * Creates a composite articulated 3rd-person character rig (head, visor/hair,
 * jacket torso, backpack, articulated arms, pelvis, femur/tibia legs, shoes,
 * plus deployable parachute canopy) driven by real 2-bone leg IK.
 */
export function createPlayerRig(): PlayerRig {
  const root = new THREE.Group();
  const pelvis = new THREE.Group();
  pelvis.position.y = 0.96;
  root.add(pelvis);

  const jacketMat = new THREE.MeshStandardMaterial({ color: 0x26466d, roughness: 0.72, metalness: 0.08 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: 0xe8e4dc, roughness: 0.8 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x2b303a, roughness: 0.86 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xd8a886, roughness: 0.65 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x261c16, roughness: 0.85 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.55 });
  const packMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.62 });

  // Soft ground contact shadow
  const contactShadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.55, 16),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.04;
  root.add(contactShadow);

  // Pelvis block
  const hips = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.25), pantsMat);
  pelvis.add(hips);

  // Torso
  const torso = new THREE.Group();
  torso.position.y = 0.08;
  pelvis.add(torso);
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.58, 0.28), jacketMat);
  chest.position.y = 0.29;
  chest.castShadow = true;
  const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.52, 0.295), shirtMat);
  lapel.position.y = 0.29;
  const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 0.16), packMat);
  backpack.position.set(0, 0.31, -0.2);
  torso.add(chest, lapel, backpack);

  // Head
  const head = new THREE.Group();
  head.position.y = 0.62;
  torso.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.165, 12, 10), skinMat);
  skull.position.y = 0.14;
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.172, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMat);
  hair.position.y = 0.16;
  const glasses = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.055, 0.06), new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.2, metalness: 0.8 }));
  glasses.position.set(0, 0.15, 0.145);
  head.add(skull, hair, glasses);

  // Arms
  const buildArm = (side: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.31, 0.53, 0);
    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.34, 0.13), jacketMat);
    upper.position.y = -0.17;
    const fore = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.3, 0.11), skinMat);
    fore.position.y = -0.45;
    pivot.add(upper, fore);
    torso.add(pivot);
    return pivot;
  };
  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // Two-bone Legs (femur = 0.46, tibia = 0.46)
  const UPPER_LEN = 0.46;
  const LOWER_LEN = 0.46;

  const buildLeg = (side: number) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.13, -0.02, 0);
    const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.16, UPPER_LEN, 0.16), pantsMat);
    thigh.position.y = -UPPER_LEN / 2;
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -UPPER_LEN;
    hip.add(knee);
    const shin = new THREE.Mesh(new THREE.BoxGeometry(0.135, LOWER_LEN, 0.135), pantsMat);
    shin.position.y = -LOWER_LEN / 2;
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.1, 0.28), shoeMat);
    shoe.position.set(0, -LOWER_LEN, 0.06);
    knee.add(shin, shoe);

    pelvis.add(hip);
    return { hip, knee };
  };
  const { hip: leftHip, knee: leftKnee } = buildLeg(-1);
  const { hip: rightHip, knee: rightKnee } = buildLeg(1);

  // Parachute canopy (visible during skydiving/bailout)
  const parachuteCanopy = new THREE.Group();
  const chuteDome = new THREE.Mesh(
    new THREE.SphereGeometry(2.8, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.7, side: THREE.DoubleSide })
  );
  chuteDome.scale.set(1.25, 0.55, 0.78);
  chuteDome.position.y = 3.2;
  parachuteCanopy.add(chuteDome);
  parachuteCanopy.visible = false;
  root.add(parachuteCanopy);

  // Optional IK foot-target debug spheres
  const debugGeo = new THREE.SphereGeometry(0.11, 8, 8);
  const ikDebugLeft = new THREE.Mesh(debugGeo, new THREE.MeshBasicMaterial({ color: 0x22c55e }));
  const ikDebugRight = new THREE.Mesh(debugGeo, new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
  ikDebugLeft.visible = false;
  ikDebugRight.visible = false;
  root.add(ikDebugLeft, ikDebugRight);

  let lastLeftY = 0;
  let lastRightY = 0;

  const updatePose = (params: {
    dt: number;
    speed: number;
    isGrounded: boolean;
    isSwimming: boolean;
    isParachuting: boolean;
    isCrouching: boolean;
    gaitPhase: number;
    leftFootGroundOffset: number;
    rightFootGroundOffset: number;
    ikDebug: boolean;
  }) => {
    const {
      dt,
      speed,
      isGrounded,
      isSwimming,
      isParachuting,
      isCrouching,
      gaitPhase,
      leftFootGroundOffset,
      rightFootGroundOffset,
      ikDebug,
    } = params;

    const damp = 1 - Math.exp(-14 * dt);
    const moveFactor = Math.min(1, speed / 7.5);
    const crouchDrop = isCrouching ? 0.28 : 0;

    parachuteCanopy.visible = isParachuting;

    if (isSwimming) {
      torso.rotation.x = THREE.MathUtils.lerp(torso.rotation.x, 1.15, damp);
      pelvis.position.y = THREE.MathUtils.lerp(pelvis.position.y, 0.45, damp);
      leftArm.rotation.x = Math.sin(gaitPhase * 1.4) * 1.1;
      rightArm.rotation.x = -Math.sin(gaitPhase * 1.4) * 1.1;
      leftHip.rotation.x = Math.sin(gaitPhase * 1.8) * 0.45;
      rightHip.rotation.x = -Math.sin(gaitPhase * 1.8) * 0.45;
      leftKnee.rotation.x = -0.25;
      rightKnee.rotation.x = -0.25;
      return { leftFootY: 0, rightFootY: 0 };
    }

    // Dynamic stride target computed per foot + ground height IK compensation
    const strideLen = moveFactor * (isCrouching ? 0.28 : 0.46);
    const liftH = moveFactor * 0.16;

    const lSin = Math.sin(gaitPhase);
    const rSin = Math.sin(gaitPhase + Math.PI);

    const lForward = lSin * strideLen;
    const rForward = rSin * strideLen;

    const lLift = isGrounded ? Math.max(0, Math.cos(gaitPhase)) * liftH : 0.18;
    const rLift = isGrounded ? Math.max(0, Math.cos(gaitPhase + Math.PI)) * liftH : 0.08;

    const hipBaseY = 0.94 - crouchDrop + (isGrounded ? Math.min(leftFootGroundOffset, rightFootGroundOffset) * 0.5 : 0);
    const bob = isGrounded ? Math.abs(Math.cos(gaitPhase)) * 0.045 * moveFactor : 0;
    pelvis.position.y = THREE.MathUtils.lerp(pelvis.position.y, hipBaseY + bob, damp);

    const lDown = Math.max(0.32, pelvis.position.y - leftFootGroundOffset - lLift);
    const rDown = Math.max(0.32, pelvis.position.y - rightFootGroundOffset - rLift);

    const lIK = solveTwoBoneIK(lForward, lDown, UPPER_LEN, LOWER_LEN);
    const rIK = solveTwoBoneIK(rForward, rDown, UPPER_LEN, LOWER_LEN);

    leftHip.rotation.x = THREE.MathUtils.lerp(leftHip.rotation.x, -lIK.hipAngle, damp);
    leftKnee.rotation.x = THREE.MathUtils.lerp(leftKnee.rotation.x, -lIK.kneeAngle, damp);
    rightHip.rotation.x = THREE.MathUtils.lerp(rightHip.rotation.x, -rIK.hipAngle, damp);
    rightKnee.rotation.x = THREE.MathUtils.lerp(rightKnee.rotation.x, -rIK.kneeAngle, damp);

    // Subtle body balance & counter-swinging arms
    torso.rotation.x = THREE.MathUtils.lerp(
      torso.rotation.x,
      isCrouching ? 0.3 : moveFactor * 0.14 + (isParachuting ? 0.12 : 0),
      damp
    );
    torso.rotation.y = THREE.MathUtils.lerp(torso.rotation.y, -lSin * 0.08 * moveFactor, damp);
    leftArm.rotation.x = THREE.MathUtils.lerp(
      leftArm.rotation.x,
      isParachuting ? -2.4 : rSin * 0.58 * moveFactor,
      damp
    );
    rightArm.rotation.x = THREE.MathUtils.lerp(
      rightArm.rotation.x,
      isParachuting ? -2.4 : lSin * 0.58 * moveFactor,
      damp
    );

    lastLeftY = leftFootGroundOffset + lLift;
    lastRightY = rightFootGroundOffset + rLift;

    ikDebugLeft.visible = ikDebug;
    ikDebugRight.visible = ikDebug;
    if (ikDebug) {
      ikDebugLeft.position.set(-0.13, lastLeftY, lForward);
      ikDebugRight.position.set(0.13, lastRightY, rForward);
    }

    return { leftFootY: lastLeftY, rightFootY: lastRightY };
  };

  return {
    root,
    pelvis,
    torso,
    head,
    leftArm,
    rightArm,
    leftHip,
    leftKnee,
    rightHip,
    rightKnee,
    parachuteCanopy,
    ikDebugLeft,
    ikDebugRight,
    updatePose,
  };
}
