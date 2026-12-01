/** Ground + water information at one point (same shape the player, vehicles and cameras already use). */
export interface TerrainSample {
  /** Ground height (m). */
  h: number;
  /** Water surface height (m), or NaN when there is no water here. */
  water: number;
  /** Water flow (m/s), 0 for still water. */
  fx: number;
  fz: number;
}
