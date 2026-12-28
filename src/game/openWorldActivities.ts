export interface StuntRampDef {
  id: string;
  name: string;
  x: number;
  z: number;
  heading: number; // radians; direction vehicle launches (+sin(h), +cos(h))
  width: number;
  length: number;
  height: number;
  reward: number;
}

export interface SpeedTrapDef {
  id: string;
  name: string;
  x: number;
  z: number;
  heading: number; // road direction normal
  width: number;
  targetKmh: number;
  baseReward: number;
}

export const STUNT_RAMPS: StuntRampDef[] = [
  { id: 'ramp_meridian', name: 'Meridian Plaza Jump', x: -16, z: -20, heading: Math.PI, width: 7, length: 12, height: 3.4, reward: 1200 },
  { id: 'ramp_beach', name: 'Boardwalk Dune Launch', x: 18, z: 86, heading: Math.PI / 2, width: 8, length: 13, height: 3.6, reward: 1200 },
  { id: 'ramp_airfield_w', name: 'Mesa Runway West', x: 215, z: 82, heading: Math.PI / 2, width: 9, length: 14, height: 4.2, reward: 1500 },
  { id: 'ramp_airfield_e', name: 'Mesa Canyon Leap', x: 325, z: 54, heading: Math.PI * 0.4, width: 9, length: 14, height: 4.6, reward: 1600 },
  { id: 'ramp_raceway', name: 'Speedway Infield Kicker', x: 680, z: 420, heading: 0, width: 10, length: 15, height: 4.5, reward: 1800 },
  { id: 'ramp_canyon_1', name: 'Redrock Arch Launch', x: 540, z: -55, heading: Math.PI * 0.45, width: 9, length: 14, height: 4.8, reward: 1800 },
  { id: 'ramp_canyon_2', name: 'Dune Crest Drop', x: 860, z: -180, heading: -Math.PI * 0.5, width: 9, length: 14, height: 4.6, reward: 1600 },
  { id: 'ramp_port', name: 'Port Verde Container Jump', x: 450, z: 840, heading: 0, width: 8, length: 13, height: 4.0, reward: 1500 },
  { id: 'ramp_timber', name: 'Timberline Ravine Leap', x: -620, z: -480, heading: Math.PI * 0.65, width: 8, length: 13, height: 4.4, reward: 1600 },
  { id: 'ramp_westshore', name: 'Westshore Pier Launch', x: -735, z: 310, heading: 0, width: 8, length: 13, height: 4.0, reward: 1500 },
  { id: 'ramp_sunset', name: 'Sunset Island Dune', x: -740, z: 620, heading: Math.PI, width: 8, length: 13, height: 4.2, reward: 1700 },
  { id: 'ramp_alpine', name: 'Alpine Ridge Drop', x: -165, z: -610, heading: 0, width: 8, length: 14, height: 4.8, reward: 2000 },
];

export const SPEED_TRAPS: SpeedTrapDef[] = [
  { id: 'trap_downtown', name: 'Meridian Straight', x: 0, z: -85, heading: 0, width: 15, targetKmh: 105, baseReward: 800 },
  { id: 'trap_coastal_e', name: 'East Highway Radar', x: 205, z: 180, heading: 0.4, width: 18, targetKmh: 120, baseReward: 1000 },
  { id: 'trap_port', name: 'Port Verde Causeway', x: 420, z: 720, heading: 1.5, width: 18, targetKmh: 125, baseReward: 1100 },
  { id: 'trap_raceway', name: 'Speedway Backstretch', x: 762, z: 342, heading: Math.PI / 2, width: 22, targetKmh: 150, baseReward: 1500 },
  { id: 'trap_desert', name: 'Redrock Flats', x: 960, z: 60, heading: 0, width: 18, targetKmh: 140, baseReward: 1300 },
  { id: 'trap_canyon', name: 'Canyon Expressway', x: 615, z: -410, heading: -0.9, width: 18, targetKmh: 130, baseReward: 1200 },
  { id: 'trap_forest', name: 'Emerald Pass', x: -740, z: -310, heading: 0, width: 18, targetKmh: 115, baseReward: 1000 },
  { id: 'trap_bridge', name: 'Sunset Bay Bridge', x: -760, z: 455, heading: 0, width: 16, targetKmh: 125, baseReward: 1200 },
];

/**
 * Pure check for triggering a Stunt Jump Ramp launch when moving quickly along the ramp.
 */
export function evaluateRampLaunch(
  px: number,
  pz: number,
  speedMs: number,
  ramp: StuntRampDef
): { launched: boolean; launchVy: number; reward: number } {
  const dist = Math.hypot(px - ramp.x, pz - ramp.z);
  const triggerRadius = Math.max(ramp.width, ramp.length) * 0.55;
  if (dist > triggerRadius || speedMs < 14) {
    return { launched: false, launchVy: 0, reward: 0 };
  }
  const launchVy = Math.min(28, 10 + speedMs * 0.42 + ramp.height * 0.8);
  const bonus = Math.round(ramp.reward + Math.max(0, speedMs - 14) * 28);
  return { launched: true, launchVy, reward: bonus };
}

/**
 * Pure check for blasting past a highway Speed Trap gantry.
 */
export function evaluateSpeedTrap(
  px: number,
  pz: number,
  speedKmh: number,
  trap: SpeedTrapDef
): { triggered: boolean; reward: number } {
  const dist = Math.hypot(px - trap.x, pz - trap.z);
  if (dist > trap.width * 0.65 || speedKmh < trap.targetKmh) {
    return { triggered: false, reward: 0 };
  }
  const over = speedKmh - trap.targetKmh;
  return {
    triggered: true,
    reward: Math.round(trap.baseReward + over * 12),
  };
}
