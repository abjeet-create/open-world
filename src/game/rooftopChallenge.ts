export type ChallengeMedal = 'gold' | 'silver' | 'bronze' | 'none';

export interface RooftopHelipadDef {
  id: string;
  name: string;
  x: number;
  z: number;
  deckSize: number; // width/diameter in meters
  towerHeight: number; // height above terrain baseY
  isGround?: boolean;
}

/**
 * Exact coordinates matching the downtown skyscrapers in src/world/landmarks.ts
 * (plus the beachfront Coastal Launchpad where the Skylark Heli spawns).
 */
export const DOWNTOWN_HELIPADS: RooftopHelipadDef[] = [
  {
    id: 'pad_beach_launch',
    name: 'Coastal Helipad',
    x: -26,
    z: 48,
    deckSize: 13,
    towerHeight: 0,
    isGround: true,
  },
  {
    id: 'pad_midtown_west',
    name: 'Midtown West Roof',
    x: -34,
    z: 4,
    deckSize: 15,
    towerHeight: 30,
  },
  {
    id: 'pad_meridian_west',
    name: 'Meridian West Spire',
    x: -34,
    z: -72,
    deckSize: 16,
    towerHeight: 74,
  },
  {
    id: 'pad_apex_east',
    name: 'Apex East Pinnacle',
    x: 36,
    z: -74,
    deckSize: 17,
    towerHeight: 86,
  },
  {
    id: 'pad_north_meridian',
    name: 'North Meridian Deck',
    x: 38,
    z: -110,
    deckSize: 15,
    towerHeight: 52,
  },
  {
    id: 'pad_east_plaza',
    name: 'East Plaza Tower',
    x: 76,
    z: 4,
    deckSize: 15,
    towerHeight: 28,
  },
];

export const PRECISION_TOUCHDOWN_BONUS = 1500;
export const ROOFTOP_TIME_LIMIT_SEC = 110;
export const ROOFTOP_BASE_REWARD = 14500;

export interface WaypointCheckInput {
  px: number;
  py: number;
  pz: number;
  vy: number;
  speedMs: number;
  wx: number;
  wy: number;
  wz: number;
  kind: 'ground' | 'ring' | 'pad';
  inAircraft: boolean;
}

export interface WaypointCheckResult {
  reached: boolean;
  precisionLanding: boolean;
}

/**
 * Pure 3D checkpoint validator for aerial rings and rooftop helipads.
 * Prevents street-level cheating by requiring proper altitude alignment.
 */
export function evaluateAerialWaypoint(input: WaypointCheckInput): WaypointCheckResult {
  const horizDist = Math.hypot(input.px - input.wx, input.pz - input.wz);
  const vertDist = Math.abs(input.py - input.wy);

  if (input.kind === 'ring') {
    const reached = input.inAircraft && horizDist <= 14.5 && vertDist <= 11.5;
    return { reached, precisionLanding: false };
  }

  if (input.kind === 'pad') {
    // Must arrive closely over the rooftop pad deck
    const overDeck = horizDist <= 9.5 && vertDist <= 4.2;
    if (!overDeck) return { reached: false, precisionLanding: false };

    // Controlled low-speed touchdown awards the Precision Landing bonus
    const gentle = Math.abs(input.vy) <= 5.5 && input.speedMs <= 9.5;
    return {
      reached: true,
      precisionLanding: input.inAircraft && gentle,
    };
  }

  return { reached: horizDist <= 11, precisionLanding: false };
}

/** Computes medal grade for the Skyline Rooftop Circuit based on clear time & precision landings. */
export function computeRooftopMedal(elapsedSec: number, precisionCount: number): ChallengeMedal {
  if (elapsedSec <= 58 && precisionCount >= 3) return 'gold';
  if (elapsedSec <= 80 && precisionCount >= 2) return 'silver';
  if (elapsedSec <= ROOFTOP_TIME_LIMIT_SEC) return 'bronze';
  return 'none';
}

export function computeRooftopPayout(
  baseReward: number,
  precisionCount: number,
  medal: ChallengeMedal
): number {
  const medalBonus = medal === 'gold' ? 6000 : medal === 'silver' ? 3000 : medal === 'bronze' ? 1000 : 0;
  return baseReward + precisionCount * PRECISION_TOUCHDOWN_BONUS + medalBonus;
}
