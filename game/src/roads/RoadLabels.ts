import * as THREE from 'three';
import { COLOURS, type RoadLines } from './RoadLines';

/**
 * Name labels of the real road centre lines (key 3). With the OSM road file the label shows the real road name, else the class (Primary Route / ...), in the colour of its line. Nothing is invented.
 * One texture per name, one sprite per label point, both made when the label first comes near the player. Parent = world.root, absolute world coordinates.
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
  /** `s` is made the first time the label comes within `showDist` (thousands of road names: textures only for the ones near the player). */
  private sprites: { s: THREE.Sprite | null; x: number; z: number; cls: number; name: string }[] = [];
  private mats = new Map<string, THREE.SpriteMaterial>();
  private built = false;
  private builtVersion = -1;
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
    this.builtVersion = this.roads.version;
    for (const r of this.sprites) if (r.s) this.group.remove(r.s); // road tiles arrived: make the label points again (materials are kept)
    this.sprites = [];
    for (const p of this.roads.labelPoints(this.opt.spacing, this.opt.max)) this.sprites.push({ s: null, x: p.x, z: p.z, cls: p.cls, name: p.name });
  }

  private make(r: { x: number; z: number; cls: number; name: string }): THREE.Sprite {
    const k = `${r.cls}|${r.name}`;
    let m = this.mats.get(k);
    if (!m) {
      m = new THREE.SpriteMaterial({ map: labelTexture(r.name, COLOURS[r.cls] ?? COLOURS[2]), depthTest: false, transparent: true, fog: false });
      this.mats.set(k, m);
    }
    const s = new THREE.Sprite(m);
    s.renderOrder = 10;
    s.position.set(r.x, this.heightAt(r.x, r.z) + this.opt.lift, r.z);
    this.group.add(s);
    return s;
  }

  /** Call every frame with the player's world position: only labels within `showDist` are drawn, each sized by its distance so it stays readable. */
  update(dt: number, px: number, pz: number): void {
    if (!this.group.visible) return;
    this.acc += dt;
    if (this.acc < 0.25) return;
    this.acc = 0;
    if (this.built && this.builtVersion !== this.roads.version) this.build();
    for (const r of this.sprites) {
      const d = Math.hypot(r.x - px, r.z - pz);
      const on = d < this.opt.showDist;
      if (on && !r.s) r.s = this.make(r);
      if (r.s) {
        r.s.visible = on;
        if (on) { const w = Math.min(320, Math.max(14, d * 0.07)); r.s.scale.set(w, w / 4, 1); }
      }
    }
  }

  dispose(): void {
    this.parent.remove(this.group);
    for (const m of this.mats.values()) { m.map?.dispose(); m.dispose(); }
  }
}
