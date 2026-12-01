import { UI_FONT } from './theme';
import type { BdPlaces, Place } from '../terrain/BdPlaces';

const LEVELS = ['Division', 'District', 'Thana', 'Union'];

/**
 * "0" key: the travel box. Four drop-down menus, Division > District > Thana > Union (each one fills the next); "Go" takes the player to the
 * CENTRE of the deepest one chosen. Under them two boxes for X and Z (game metres, x = east, z = south): numbers typed there win over the menus.
 * `onGo(x, z, label)` returns null when it worked (the box closes) or a message when it could not (the box stays open and shows it).
 * `blocked()` = true while the player is not walking (vehicle, free camera, a menu open ...): the key is then left alone.
 * The UI owns no game logic.
 */
export class GotoPanel {
  private overlay = document.createElement('div');
  private panel = document.createElement('div');
  private selects: HTMLSelectElement[] = [];
  private centre = document.createElement('div');
  private inX = document.createElement('input');
  private inZ = document.createElement('input');
  private note = document.createElement('div');
  private lists: Place[][] = [[], [], [], []];

  constructor(
    parent: HTMLElement,
    private opt: {
      places: () => BdPlaces | null;
      onGo: (x: number, z: number, label: string) => string | null;
      /** The canvas: pointer lock is requested again on it after a successful jump. */
      lockTarget: HTMLElement | undefined;
      blocked: () => boolean;
      here: () => { x: number; z: number };
      blockedText: string;
      toast: (text: string) => void;
    },
  ) {
    Object.assign(this.overlay.style, {
      position: 'fixed', inset: '0', zIndex: '86', display: 'none', alignItems: 'center', justifyContent: 'center',
      padding: '20px', background: 'rgba(3,10,14,.74)', backdropFilter: 'blur(6px)', pointerEvents: 'auto',
    });
    Object.assign(this.panel.style, {
      width: 'min(440px,96vw)', maxHeight: '94vh', overflowY: 'auto', borderRadius: '20px', border: '1px solid rgba(255,255,255,.2)',
      background: 'linear-gradient(155deg,#172b30,#0b171b)', color: '#fff', padding: '24px',
      boxShadow: '0 24px 70px rgba(0,0,0,.5)', fontFamily: UI_FONT,
    });
    const title = document.createElement('div');
    title.textContent = '📍 Where do you want to go?';
    Object.assign(title.style, { fontSize: '22px', fontWeight: '800', marginBottom: '6px' });
    const sub = document.createElement('div');
    sub.textContent = 'Pick a Division, then a District, Thana and Union: you go to the centre of the last one you pick. Or type X and Z. Close with 0 or Esc.';
    Object.assign(sub.style, { fontSize: '14px', color: 'rgba(255,255,255,.7)', lineHeight: '1.6', marginBottom: '14px' });
    this.panel.append(title, sub);

    const styleField = (el: HTMLElement): void => {
      Object.assign(el.style, {
        display: 'block', width: '100%', boxSizing: 'border-box', marginTop: '4px', padding: '9px 12px', borderRadius: '10px',
        border: '1px solid rgba(255,255,255,.25)', background: '#10252a', color: '#fff', font: `600 15px ${UI_FONT}`, outline: 'none',
      });
    };
    LEVELS.forEach((name, level) => {
      const wrap = document.createElement('label');
      wrap.style.cssText = 'display:block;font-size:13px;color:rgba(255,255,255,.75);margin-bottom:10px;';
      wrap.textContent = name;
      const sel = document.createElement('select');
      styleField(sel);
      sel.addEventListener('change', () => this.onPick(level));
      this.selects.push(sel);
      wrap.appendChild(sel);
      this.panel.appendChild(wrap);
    });
    Object.assign(this.centre.style, { fontSize: '13px', color: '#7fe9ff', minHeight: '18px', marginBottom: '12px' });
    this.panel.appendChild(this.centre);

    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:10px;';
    for (const [el, label] of [[this.inX, 'X (east)'], [this.inZ, 'Z (south)']] as const) {
      const wrap = document.createElement('label');
      wrap.style.cssText = 'flex:1;display:block;font-size:13px;color:rgba(255,255,255,.75);';
      wrap.textContent = label;
      el.type = 'text'; el.inputMode = 'decimal'; el.autocomplete = 'off'; el.spellcheck = false;
      styleField(el);
      el.style.background = 'rgba(255,255,255,.08)';
      el.addEventListener('keydown', (e) => {
        if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); this.go(); }
      });
      wrap.appendChild(el);
      row.appendChild(wrap);
    }
    this.panel.appendChild(row);

    Object.assign(this.note.style, { display: 'none', marginTop: '14px', padding: '9px 12px', borderRadius: '10px', background: 'rgba(220,60,60,.2)', border: '1px solid rgba(255,120,120,.5)', fontSize: '14px', lineHeight: '1.55' });
    const btns = document.createElement('div');
    btns.style.cssText = 'display:flex;gap:10px;justify-content:flex-end;margin-top:18px;';
    const mk = (text: string, primary: boolean, fn: () => void): HTMLButtonElement => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = text;
      Object.assign(b.style, {
        border: primary ? '1px solid #ffd21f' : '1px solid rgba(255,255,255,.25)', borderRadius: '10px', padding: '9px 16px',
        background: primary ? 'rgba(255,210,31,.2)' : 'rgba(255,255,255,.08)', color: '#fff', font: `600 14px ${UI_FONT}`, cursor: 'pointer',
      });
      b.addEventListener('click', fn);
      return b;
    };
    btns.append(mk('Close', false, () => this.close()), mk('Go', true, () => this.go()));
    this.panel.append(this.note, btns);
    // typing / arrow keys inside the box must never reach the game (digits are debug keys, WASD would move the player)
    this.panel.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.code === 'Escape') { e.preventDefault(); this.close(); } });
    this.panel.addEventListener('keyup', (e) => e.stopPropagation());
    this.overlay.appendChild(this.panel);
    this.overlay.addEventListener('click', (e) => { if (e.target === this.overlay) this.close(); });
    parent.appendChild(this.overlay);
    // capture phase: the 0 key is taken before the game sees it
    window.addEventListener('keydown', this.onKey, true);
  }

  get isOpen(): boolean { return this.overlay.style.display === 'flex'; }

  /** Same as pressing 0 (the touch menu calls this). */
  toggle(): void {
    if (this.isOpen) this.close(true);
    else if (this.opt.blocked()) this.opt.toast(this.opt.blockedText);
    else this.open();
  }

  open(): void {
    const h = this.opt.here();
    this.inX.placeholder = String(Math.round(h.x));
    this.inZ.placeholder = String(Math.round(h.z));
    this.inX.value = ''; this.inZ.value = '';
    this.note.style.display = 'none';
    const pl = this.opt.places();
    this.fill(0, pl ? pl.divisions : []);
    if (!pl) this.fail('The place list is still loading (a few seconds after the game starts). You can already type X and Z.');
    this.overlay.style.display = 'flex';
    if (document.pointerLockElement) document.exitPointerLock(); // the mouse is needed for the menus
    this.selects[0]!.focus();
  }

  close(relock = false): void {
    this.overlay.style.display = 'none';
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (relock) this.relock();
  }

  private relock(): void {
    try {
      const p = (this.opt.lockTarget as (HTMLElement & { requestPointerLock(): Promise<void> | void }) | undefined)?.requestPointerLock();
      if (p && typeof (p as Promise<void>).catch === 'function') (p as Promise<void>).catch(() => undefined);
    } catch { /* the browser refused: the first click on the game locks it again */ }
  }

  /** Fills menu `level` with `list` (first entry = nothing chosen) and clears every menu below it. */
  private fill(level: number, list: Place[]): void {
    this.lists[level] = list;
    const sel = this.selects[level]!;
    sel.textContent = '';
    const none = document.createElement('option');
    none.value = '';
    none.textContent = list.length ? `- choose a ${LEVELS[level]!.toLowerCase()} -` : level === 0 ? '- list loading -' : `- choose the ${LEVELS[level - 1]!.toLowerCase()} first -`;
    sel.appendChild(none);
    list.forEach((p, i) => {
      const o = document.createElement('option');
      o.value = String(i); o.textContent = p.name;
      sel.appendChild(o);
    });
    sel.disabled = list.length === 0;
    for (let l = level + 1; l < 4; l++) this.fill(l, []);
    this.showCentre();
  }

  private chosen(level: number): Place | null {
    const v = this.selects[level]!.value;
    return v === '' ? null : this.lists[level]![Number(v)] ?? null;
  }

  private onPick(level: number): void {
    const p = this.chosen(level), pl = this.opt.places();
    if (level < 3) {
      const kids = !p || !pl ? [] : level === 0 ? pl.districtsOf(p.index) : level === 1 ? pl.thanasOf(p.index) : pl.unionsOf(p.index);
      this.fill(level + 1, kids);
    }
    this.showCentre();
  }

  /** The deepest menu that has a choice. */
  private deepest(): { place: Place; level: number } | null {
    for (let l = 3; l >= 0; l--) { const p = this.chosen(l); if (p) return { place: p, level: l }; }
    return null;
  }

  private showCentre(): void {
    const d = this.deepest();
    this.centre.textContent = d ? `${d.place.name} ${LEVELS[d.level]}: centre X ${d.place.x}, Z ${d.place.z}` : '';
    this.note.style.display = 'none';
  }

  /** Numbers from the two boxes. "160 192" typed into the first box alone works too. */
  private parse(): [number, number] | null {
    const num = (s: string): number[] => (s.replace(/,/g, ' ').match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    const a = num(this.inX.value), b = num(this.inZ.value);
    if (a.length >= 2 && b.length === 0) return [a[0]!, a[1]!];
    if (a.length === 1 && b.length === 1) return [a[0]!, b[0]!];
    return null;
  }

  private go(): void {
    const typed = this.inX.value.trim() !== '' || this.inZ.value.trim() !== '';
    if (typed) {
      const v = this.parse();
      if (!v) return this.fail('Type both X and Z as numbers (for example X = 160, Z = 192).');
      const err = this.opt.onGo(v[0], v[1], `X ${Math.round(v[0])}, Z ${Math.round(v[1])}`);
      if (err) return this.fail(err);
      return this.close(true);
    }
    const d = this.deepest();
    if (!d) return this.fail('Choose a place in the menus, or type X and Z.');
    const parts: string[] = [];
    for (let l = 3; l >= 0; l--) { const q = this.chosen(l); if (q) parts.push(`${q.name} ${LEVELS[l]}`); }
    const err = this.opt.onGo(d.place.x, d.place.z, parts.join(', '));
    if (err) return this.fail(err);
    this.close(true);
  }

  private fail(text: string): void {
    this.note.textContent = text;
    this.note.style.display = 'block';
  }

  private onKey = (e: KeyboardEvent): void => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    if (e.code === 'Escape' && this.isOpen) { e.stopImmediatePropagation(); this.close(); return; }
    if (e.code !== 'Digit0' && e.code !== 'Numpad0') return;
    if (e.repeat) return;
    if (this.isOpen) { e.preventDefault(); e.stopImmediatePropagation(); this.close(true); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault(); e.stopImmediatePropagation();
    this.toggle();
  };

  dispose(): void {
    window.removeEventListener('keydown', this.onKey, true);
    this.overlay.remove();
  }
}
