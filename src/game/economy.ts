import { PROPERTIES, VEHICLE_CATALOG } from '../world/types';

export interface SaveState {
  cash: number;
  x: number;
  y: number;
  z: number;
  ownedProperties: string[];
  ownedVehicles: string[];
  completedMissions: string[];
  collectedStashes: string[];
  selectedPaint: string;
  timeOfDay: number;
  bestRooftopTimeSec: number | null;
}

export const SAVE_STORAGE_KEY = 'solstice_coast_save_v1';

export function createInitialSave(): SaveState {
  return {
    cash: 25000,
    x: 0,
    y: 4.7,
    z: 30,
    ownedProperties: [],
    ownedVehicles: ['apex_gt'],
    completedMissions: [],
    collectedStashes: [],
    selectedPaint: '#d93829',
    timeOfDay: 15.6,
    bestRooftopTimeSec: null,
  };
}

export function canPurchaseProperty(save: SaveState, propertyId: string): {
  ok: boolean;
  reason?: string;
  price?: number;
} {
  const prop = PROPERTIES.find((p) => p.id === propertyId);
  if (!prop) return { ok: false, reason: 'Property not found.' };
  if (save.ownedProperties.includes(propertyId)) return { ok: false, reason: 'Already owned.' };
  if (save.cash < prop.price) return { ok: false, reason: 'Insufficient funds.' };
  return { ok: true, price: prop.price };
}

export function applyPropertyPurchase(save: SaveState, propertyId: string): SaveState {
  const check = canPurchaseProperty(save, propertyId);
  if (!check.ok || !check.price) return save;
  return {
    ...save,
    cash: save.cash - check.price,
    ownedProperties: [...save.ownedProperties, propertyId],
  };
}

export function calculatePassiveIncomePerSec(ownedProperties: string[]): number {
  let perMin = 0;
  for (const id of ownedProperties) {
    const p = PROPERTIES.find((item) => item.id === id);
    if (p) perMin += p.incomePerMin;
  }
  return perMin / 60;
}

export function canPurchaseVehicle(save: SaveState, vehicleId: string): {
  ok: boolean;
  reason?: string;
  price?: number;
} {
  const veh = VEHICLE_CATALOG.find((v) => v.id === vehicleId);
  if (!veh) return { ok: false, reason: 'Vehicle not found.' };
  if (save.ownedVehicles.includes(vehicleId)) return { ok: true, price: 0 };
  if (save.cash < veh.price) return { ok: false, reason: 'Insufficient funds.' };
  return { ok: true, price: veh.price };
}

export function applyVehiclePurchase(save: SaveState, vehicleId: string): SaveState {
  const check = canPurchaseVehicle(save, vehicleId);
  if (!check.ok) return save;
  if (save.ownedVehicles.includes(vehicleId)) return save;
  return {
    ...save,
    cash: save.cash - (check.price ?? 0),
    ownedVehicles: [...save.ownedVehicles, vehicleId],
  };
}

export function serializeSave(save: SaveState): string {
  return JSON.stringify(save);
}

export function deserializeSave(raw: string | null): SaveState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SaveState>;
    if (typeof parsed.cash !== 'number' || !Array.isArray(parsed.ownedProperties)) return null;
    return {
      ...createInitialSave(),
      ...parsed,
    };
  } catch {
    return null;
  }
}
