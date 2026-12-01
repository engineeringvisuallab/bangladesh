import type { VehicleId } from './VehicleSpec';

/** Fuel (m3) each vehicle can carry. Fuel stations / mine loading return as a later Bangladesh step; only the cargo table is kept for Vehicle.ts. */
export const CARGO_CAP: Partial<Record<VehicleId, number>> = {
  rickshaw: 0.5, auto: 1, sedan: 1, jeep: 2, pickup: 4, bus: 4, tanker: 6,
};
