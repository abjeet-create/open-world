export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export type WeatherMode = 'clear' | 'sunset' | 'overcast' | 'storm' | 'night';

export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';

export type CameraMode = 'chase' | 'close' | 'first-person' | 'drone';

export type BiomeType =
  | 'ocean'
  | 'beach'
  | 'city'
  | 'plains'
  | 'forest'
  | 'desert'
  | 'mountain'
  | 'snow';

export type VehicleCategory = 'car' | 'suv' | 'police' | 'helicopter' | 'jet' | 'boat' | 'yacht';

export interface VehicleConfig {
  id: string;
  name: string;
  category: VehicleCategory;
  price: number;
  maxSpeed: number; // m/s
  accel: number;
  turnRate: number;
  color: string;
  description: string;
}

export interface PropertyDef {
  id: string;
  name: string;
  district: string;
  price: number;
  incomePerMin: number;
  x: number;
  z: number;
  description: string;
}

export interface MissionWaypoint {
  x: number;
  y?: number;
  z: number;
  kind?: 'ground' | 'ring' | 'pad';
  label?: string;
}

export interface MissionDef {
  id: string;
  title: string;
  type: 'race' | 'delivery' | 'flight' | 'collect';
  reward: number;
  description: string;
  timeLimit: number;
  requiresHelicopter?: boolean;
  waypoints: MissionWaypoint[];
}

export interface WorldSettings {
  timeOfDay: number; // 0..24
  autoCycleTime: boolean;
  weather: WeatherMode;
  windStrength: number; // 0..2
  waveHeight: number; // 0.2..2.5
  streamRadius: number; // 2..5 chunks
  quality: GraphicsQuality;
  ikDebug: boolean;
  muted: boolean;
}

export interface MinimapEntity {
  x: number;
  z: number;
  type: 'vehicle' | 'police' | 'mission' | 'property' | 'npc' | 'train' | 'helipad' | 'ramp' | 'speedtrap';
  heading?: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  x: number;
  y: number;
  z: number;
  heading: number;
  district: string;
  biome: BiomeType;
  speedKmh: number;
  altitude: number;
  hp: number;
  maxHp: number;
  stamina: number;
  cash: number;
  wantedStars: number;
  wantedEvadePct: number;
  isSwimming: boolean;
  isParachuting: boolean;
  isCrouching: boolean;
  inVehicle: boolean;
  vehicleName: string;
  vehicleCategory: VehicleCategory | null;
  fuel: number;
  boost: number;
  vehicleHealth: number;
  interactPrompt: string | null;
  cameraMode: CameraMode;
  timeOfDay: number;
  weather: WeatherMode;
  activeMission: {
    id: string;
    title: string;
    step: number;
    total: number;
    distance: number;
    timeLeft: number;
    reward: number;
    targetAlt?: number;
    checkpointLabel?: string;
    checkpointKind?: 'ground' | 'ring' | 'pad';
    precisionTouchdowns?: number;
  } | null;
  toast: string | null;
  chunksLoaded: number;
  ownedProperties: string[];
  ownedVehicles: string[];
  completedMissions: string[];
  bestRooftopTimeSec: number | null;
  collectedStashes: number;
  totalStashes: number;
  selectedPaint: string;
  minimapEntities: MinimapEntity[];
  ikLeftFootY: number;
  ikRightFootY: number;
  fps: number;
}

export const WATER_LEVEL = 0.0;
export const CHUNK_SIZE = 96;
export const WORLD_HALF_SIZE = 1800;

export const VEHICLE_CATALOG: VehicleConfig[] = [
  {
    id: 'apex_gt',
    name: 'Apex GT',
    category: 'car',
    price: 0,
    maxSpeed: 48,
    accel: 24,
    turnRate: 2.35,
    color: '#d93829',
    description: 'Twin-turbo coastal coupe · High top speed',
  },
  {
    id: 'terra_4x4',
    name: 'Terra 4x4',
    category: 'suv',
    price: 18000,
    maxSpeed: 34,
    accel: 18,
    turnRate: 2.0,
    color: '#3f5a4a',
    description: 'All-terrain SUV · Stable mountain climbs',
  },
  {
    id: 'patrol_v8',
    name: 'Patrol Cruiser',
    category: 'police',
    price: 25000,
    maxSpeed: 44,
    accel: 22,
    turnRate: 2.25,
    color: '#1e293b',
    description: 'Interceptor sedan · Roof lightbar',
  },
  {
    id: 'skylark_heli',
    name: 'Skylark Heli',
    category: 'helicopter',
    price: 65000,
    maxSpeed: 42,
    accel: 20,
    turnRate: 1.8,
    color: '#e5e7eb',
    description: 'Utility rotorcraft · Vertical takeoff & hover',
  },
  {
    id: 'aero_jet',
    name: 'Aero Jet',
    category: 'jet',
    price: 120000,
    maxSpeed: 76,
    accel: 26,
    turnRate: 1.35,
    color: '#f8fafc',
    description: 'Private light jet · High-speed coastal flight',
  },
  {
    id: 'nautica_gt',
    name: 'Nautica GT',
    category: 'boat',
    price: 28000,
    maxSpeed: 34,
    accel: 18,
    turnRate: 2.1,
    color: '#0e7490',
    description: 'Planing speedboat · Agile open-water handling',
  },
  {
    id: 'solstice_yacht',
    name: 'Marina Yacht',
    category: 'yacht',
    price: 95000,
    maxSpeed: 22,
    accel: 10,
    turnRate: 1.15,
    color: '#f1f5f9',
    description: 'Luxury coastal cruiser · Smooth wave deck',
  },
];

export const PAINT_SWATCHES = [
  { name: 'Crimson', hex: '#d93829' },
  { name: 'Obsidian', hex: '#1e2430' },
  { name: 'Adriatic', hex: '#1d6fa5' },
  { name: 'Pearl', hex: '#edf0f3' },
  { name: 'Amber Gold', hex: '#d99124' },
  { name: 'Pine Matte', hex: '#385242' },
];

export const PROPERTIES: PropertyDef[] = [
  {
    id: 'beach_villa',
    name: 'Palm Cove Villa',
    district: 'Solstice Beach',
    price: 15000,
    incomePerMin: 2400,
    x: -72,
    z: 92,
    description: 'Oceanfront terrace overlooking the marina.',
  },
  {
    id: 'downtown_loft',
    name: 'Meridian Penthouse',
    district: 'Downtown',
    price: 35000,
    incomePerMin: 5200,
    x: 28,
    z: -48,
    description: 'High-rise corner suite on Solstice Avenue.',
  },
  {
    id: 'airstrip_hangar',
    name: 'Mesa Airfield Hangar',
    district: 'Solstice Airfield',
    price: 55000,
    incomePerMin: 8000,
    x: 252,
    z: 70,
    description: 'Private runway bay with aircraft access.',
  },
  {
    id: 'marina_slip',
    name: 'Lighthouse Marina Slip',
    district: 'Harbor',
    price: 42000,
    incomePerMin: 6000,
    x: -148,
    z: 185,
    description: 'Protected deep-water berth near the pier.',
  },
  {
    id: 'raceway_suite',
    name: 'Speedway Paddock Suite',
    district: 'Solstice Raceway',
    price: 68000,
    incomePerMin: 9500,
    x: 680,
    z: 325,
    description: 'Trackside glass lounge overlooking the main straight.',
  },
  {
    id: 'canyon_ranch',
    name: 'Redrock Canyon Ranch',
    district: 'Canyon Springs',
    price: 48000,
    incomePerMin: 7200,
    x: 780,
    z: -240,
    description: 'Sandstone oasis compound beneath towering desert arches.',
  },
  {
    id: 'alpine_chalet',
    name: 'Sierra Summit Chalet',
    district: 'Alpine Ski Village',
    price: 75000,
    incomePerMin: 11000,
    x: -180,
    z: -680,
    description: 'Timber lodge perched high above the snowline switchbacks.',
  },
  {
    id: 'sunset_cove',
    name: 'Sunset Island Estate',
    district: 'Sunset Island',
    price: 88000,
    incomePerMin: 13500,
    x: -740,
    z: 680,
    description: 'Secluded island compound accessible by bridge or speedboat.',
  },
];

export const MISSIONS: MissionDef[] = [
  {
    id: 'coast_sprint',
    title: 'Coastline Sprint',
    type: 'race',
    reward: 8500,
    description: 'Clear 6 checkpoints along the coastal highway loop before time expires.',
    timeLimit: 75,
    waypoints: [
      { x: 0, z: 38 },
      { x: 75, z: 58 },
      { x: 162, z: 22 },
      { x: 170, z: -85 },
      { x: 65, z: -155 },
      { x: -30, z: -120 },
    ],
  },
  {
    id: 'harbor_express',
    title: 'Harbor Express',
    type: 'delivery',
    reward: 6200,
    description: 'Deliver medical cargo from Downtown Plaza to the Lighthouse Dock.',
    timeLimit: 65,
    waypoints: [
      { x: -58, z: 48 },
      { x: -115, z: 120 },
      { x: -148, z: 185 },
    ],
  },
  {
    id: 'summit_survey',
    title: 'Summit Aerial Survey',
    type: 'flight',
    reward: 12000,
    description: 'Fly above the northern alpine ridge beacons and return over the harbor.',
    timeLimit: 95,
    waypoints: [
      { x: 105, y: 55, z: -210 },
      { x: -35, y: 92, z: -265 },
      { x: -165, y: 60, z: -145 },
      { x: -145, y: 38, z: 185 },
    ],
  },
  {
    id: 'mesa_run',
    title: 'Desert Mesa Run',
    type: 'delivery',
    reward: 7400,
    description: 'Run supply crates out to the Mesa Airfield control tower.',
    timeLimit: 60,
    waypoints: [
      { x: 125, z: 15 },
      { x: 205, z: 48 },
      { x: 256, z: 68 },
    ],
  },
  {
    id: 'rooftop_circuit',
    title: 'Skyline Rooftop Circuit',
    type: 'flight',
    reward: 14500,
    requiresHelicopter: true,
    description:
      'Thread downtown sky-gates and execute precision rooftop landings across 5 skyscrapers in the Skylark Heli.',
    timeLimit: 110,
    waypoints: [
      { x: -34, y: 36.3, z: 4, kind: 'pad', label: 'Midtown West Roof' },
      { x: -34, y: 62, z: -34, kind: 'ring', label: 'Solstice Sky-Gate' },
      { x: -34, y: 80.3, z: -72, kind: 'pad', label: 'Meridian West Spire' },
      { x: 1, y: 98, z: -73, kind: 'ring', label: 'Skybridge Gate' },
      { x: 36, y: 92.3, z: -74, kind: 'pad', label: 'Apex East Pinnacle' },
      { x: 38, y: 58.3, z: -110, kind: 'pad', label: 'North Meridian Deck' },
      { x: 58, y: 48, z: -34, kind: 'ring', label: 'East Corridor Gate' },
      { x: 76, y: 34.3, z: 4, kind: 'pad', label: 'East Plaza Tower' },
    ],
  },
  {
    id: 'grand_tour',
    title: 'Grand Solstice Tour',
    type: 'race',
    reward: 28000,
    description:
      'Cross-continent highway marathon linking Port Verde, Solstice Speedway, Redrock Canyon, Alpine Village, and Timberline Lake.',
    timeLimit: 240,
    waypoints: [
      { x: 165, z: 380, label: 'South Causeway' },
      { x: 420, z: 820, label: 'Port Verde Docks' },
      { x: 680, z: 535, label: 'Solstice Speedway' },
      { x: 960, z: 80, label: 'Desert Straight' },
      { x: 780, z: -240, label: 'Canyon Springs' },
      { x: 340, z: -690, label: 'North Ridge Pass' },
      { x: -180, z: -680, label: 'Alpine Ski Village' },
      { x: -680, z: -520, label: 'Timberline Village' },
      { x: -780, z: 240, label: 'Westshore Cove' },
      { x: 0, z: 38, label: 'Downtown Finish' },
    ],
  },
  {
    id: 'canyon_blitz',
    title: 'Redrock Canyon Blitz',
    type: 'race',
    reward: 18500,
    description: 'Blast east from Mesa Airfield through natural stone arches and turbine ridges to Canyon Springs.',
    timeLimit: 130,
    waypoints: [
      { x: 270, z: 66, label: 'Mesa Runway' },
      { x: 520, z: -40, label: 'West Arch' },
      { x: 680, z: -135, label: 'Twin Arch Canyon' },
      { x: 780, z: -240, label: 'Canyon Springs' },
      { x: 960, z: -40, label: 'Solar Ridge' },
      { x: 680, z: 420, label: 'Speedway Finish' },
    ],
  },
  {
    id: 'island_hop',
    title: 'Archipelago Sea Run',
    type: 'race',
    reward: 15000,
    description: 'High-speed coastal boat circuit sweeping past the Ferris Pier, Beacon Island, Sunset Island, and Crescent Atoll.',
    timeLimit: 140,
    waypoints: [
      { x: -145, z: 210, label: 'Harbor Exit' },
      { x: -55, z: 225, label: 'Ferris Pier' },
      { x: -295, z: 280, label: 'Beacon Island' },
      { x: -560, z: 580, label: 'Bay Channel' },
      { x: -720, z: 860, label: 'Sunset Island South' },
      { x: 80, z: 960, label: 'Crescent Atoll' },
    ],
  },
];
