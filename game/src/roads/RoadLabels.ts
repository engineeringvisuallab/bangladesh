import * as THREE from 'three';
import { COLOURS, type RoadLines } from './RoadLines';

/**
 * Name labels of the real road centre lines (key 3, Step 2d-LABELS). The BGD_roads shapefile has NO road name or number, only the class
 * (Primary Route / Secondary Route / Other road): so the label shows that class, in the colour of its line. Nothing is invented.
 * One shared texture per class; one sprite per label point, built on the first use. Parent = world.root, absolute world coordinates.
 */
export interface RoadLabelOptions { spacing: number; max: number; showDist: number; lift: number }

function labelTexture(text: string, rgb: [number, number, number]): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(255,255,255,0.92)';
  g.fillRect(0, 0, 256, 64);
  g.strokeStyle = `rgb(${Math.round(rgb[0] * 255)},${Math.round(rgb[1] * 255)},${Math.round(rgb[2] * 255)})`;
  g.lineWidth = 8;
  g.strokeRect(4, 4, 248, 56);
  g.fillStyle = '#111';
  g.font = 'bold 30px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 128, 34, 236);
  return new THREE.CanvasTexture(c);
}

export class RoadLabels {
  readonly group = new THREE.Group();
  private sprites: { s: THREE.Sprite; x: number; z: number }[] = [];
  private mats = new Map<number, THREE.SpriteMaterial>();
  private built = false;
  private acc = 0;

  constructor(private parent: THREE.Object3D, private roads: RoadLines, private heightAt: (x: number, z: number) => number, private opt: RoadLabelOptions) {
    this.group.name = 'RoadLabels';
    this.group.visible = false;
    parent.add(this.group);
  }

  get visible(): boolean { return this.group.visible; }

  setVisible(on: boolean): void {
    if (on && !this.built) this.build();
    this.group.visible = on;
    this.acc = 1; // refresh at once
  }

  private build(): void {
    this.built = true;
    for (const p of this.roads.labelPoints(this.opt.spacing, this.opt.max)) {
      let m = this.mats.get(p.cls);
      if (!m) {
        m = new THREE.SpriteMaterial({ map: labelTexture(p.name, COLOURS[p.cls] ?? COLOURS[2]), depthTest: false, transparent: true, fog: false });
        this.mats.set(p.cls, m);
      }
      const s = new THREE.Sprite(m);
      s.renderOrder = 10;
      s.position.set(p.x, this.heightAt(p.x, p.z) + this.opt.lift, p.z);
      s.visible = false;
      this.group.add(s);
      this.sprites.push({ s, x: p.x, z: p.z });
    }
  }

  /** Call every frame with the player's world position: only labels within `showDist` are drawn, each sized by its distance so it stays readable. */
  update(dt: number, px: number, pz: number): void {
    if (!this.group.visible) return;
    this.acc += dt;
    if (this.acc < 0.25) return;
    this.acc = 0;
    for (const r of this.sprites) {
      const d = Math.hypot(r.x - px, r.z - pz);
      r.s.visible = d < this.opt.showDist;
      if (r.s.visible) { const w = Math.min(320, Math.max(14, d * 0.07)); r.s.scale.set(w, w / 4, 1); }
    }
  }

  dispose(): void {
    this.parent.remove(this.group);
    for (const m of this.mats.values()) { m.map?.dispose(); m.dispose(); }
  }
}
