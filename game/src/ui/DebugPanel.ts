import { UI_FONT } from './theme';
import type { WorldStats } from '../world/WorldManager';

/** Data the overlay shows (master prompt, section 14). */
export interface DebugData {
  fps: number;
  frameMs: number;
  world: WorldStats;
  origin: { x: number; z: number };
  physicsBodies: number;
  physicsColliders: number;
  colliderChunks: number;
  groundHeight: number;
  playerState: string;
  speedKmh: number;
  visibleObjects: number;
  triangles: number;
  geometries: number;
  textures: number;
  heapMB: number | null;
  lodDistances: readonly number[];
  chunkSize: number;
  streamingState: string;
}

/** Optional debug overlay (F3). Never takes the mouse, updates 4 times a second. */
export class DebugPanel {
  private el = document.createElement('pre');
  private visible = false;
  private acc = 1;

  constructor(parent: HTMLElement) {
    Object.assign(this.el.style, {
      position: 'fixed', left: '10px', bottom: '10px', margin: '0', padding: '8px 10px', zIndex: '60', pointerEvents: 'none', display: 'none',
      font: `12px/1.45 ${UI_FONT}, ui-monospace, monospace`, color: '#d8ffe9', background: 'rgba(0,30,20,.72)', borderRadius: '8px', whiteSpace: 'pre', maxWidth: '92vw',
    } satisfies Partial<CSSStyleDeclaration>);
    parent.appendChild(this.el);
  }

  get isVisible(): boolean { return this.visible; }
  setVisible(on: boolean): void { this.visible = on; this.el.style.display = on ? 'block' : 'none'; this.acc = 1; }
  toggle(): void { this.setVisible(!this.visible); }

  update(dt: number, data: () => DebugData): void {
    if (!this.visible) return;
    this.acc += dt;
    if (this.acc < 0.25) return;
    this.acc = 0;
    const d = data(), w = d.world;
    const lines = [
      `FPS ${d.fps.toFixed(0)}  (${d.frameMs.toFixed(1)} ms)`,
      `Position  x ${w.playerX.toFixed(1)}  z ${w.playerZ.toFixed(1)}  ground ${d.groundHeight.toFixed(1)} m   speed ${d.speedKmh.toFixed(0)} km/h`,
      `Chunk ${w.chunkId}  (size ${d.chunkSize} m)   origin shift x ${d.origin.x.toFixed(0)} z ${d.origin.z.toFixed(0)}`,
      `Chunks  active ${w.active}  loading ${w.loading}  queued ${w.queued}  unloading ${w.unloading}`,
      `Built ${w.builtTotal}  disposed ${w.disposedTotal}  (active = built - disposed - replaced)`,
      `LOD distances ${d.lodDistances.join(' / ')} m   streaming: ${d.streamingState}`,
      `Visible objects ${d.visibleObjects}  triangles ${d.triangles}  geometries ${d.geometries}  textures ${d.textures}`,
      `Chunk geometry ${w.loadedGeometries}  ~${w.approxMB.toFixed(1)} MB   JS heap ${d.heapMB === null ? 'n/a' : d.heapMB.toFixed(0) + ' MB'}`,
      `Physics bodies ${d.physicsBodies}  colliders ${d.physicsColliders}  ground colliders ${d.colliderChunks}`,
      `Player ${d.playerState}`,
    ];
    this.el.textContent = lines.join('\n');
  }
}
