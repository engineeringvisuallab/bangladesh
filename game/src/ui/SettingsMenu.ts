import { UI_FONT } from './theme';
import { currentChoice, setQualityChoice, type QualityChoice } from '../core/Quality';
import { SHADOW_NAMES, type ShadowChoice, type ShadowLevel } from '../core/ShadowQuality';
import type { TimeMode } from '../environment/DayNight';
import type { HudSettings } from './HudSettings';
import { getToolbar } from './Toolbar';
import { holdUi } from './AutoHide';

/** What the menu needs from the game (it owns no game logic itself). */
export interface SettingsHooks {
  getTimeMode(): TimeMode;
  setTimeMode(mode: TimeMode): void;
  getMuted(): boolean;
  setMuted(muted: boolean): void;
  getDebug(): boolean;
  setDebug(on: boolean): void;
  getPerf?(): boolean;
  setPerf?(on: boolean): void;
  getShadow?(): { choice: ShadowChoice; level: ShadowLevel };
  setShadow?(choice: ShadowChoice): void;
}

const CSS = `
.bdm-gear{width:46px;height:46px;border-radius:12px;border:1px solid rgba(255,255,255,.48);background:linear-gradient(135deg,#0b7a57,#00432f);color:#fff;font-size:22px;cursor:pointer;pointer-events:auto;box-shadow:0 4px 16px rgba(0,0,0,.28);order:1}
.bdm-gear:hover{filter:brightness(1.15)}
.bdm-overlay{position:fixed;inset:0;z-index:950;display:none;align-items:center;justify-content:center;padding:16px;background:rgba(0,20,12,.74);backdrop-filter:blur(6px);pointer-events:auto;font-family:${UI_FONT};color:#fff}
.bdm-panel{width:min(620px,96vw);max-height:min(88vh,860px);overflow:auto;border-radius:20px;border:1px solid rgba(255,255,255,.2);background:linear-gradient(155deg,#0d3b2c,#06231a);padding:22px 24px 20px;box-shadow:0 24px 70px rgba(0,0,0,.5)}
.bdm-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:4px}
.bdm-title{font-size:24px;font-weight:800}
.bdm-close{border:1px solid rgba(255,255,255,.25);border-radius:10px;padding:7px 13px;background:rgba(255,255,255,.08);color:#fff;font:500 14px ${UI_FONT};cursor:pointer}
.bdm-sec{margin-top:16px}.bdm-sec>h3{margin:0 0 8px;font-size:15px;font-weight:700;color:#ffd21f}
.bdm-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.bdm-btn{padding:10px;border-radius:12px;border:1px solid rgba(255,255,255,.17);background:rgba(255,255,255,.055);color:#fff;font:600 14px ${UI_FONT};cursor:pointer}
.bdm-btn:hover{background:rgba(255,210,31,.12);border-color:#ffd21f}
.bdm-btn.on{background:rgba(255,210,31,.2);border-color:#ffd21f;box-shadow:0 0 0 1px #ffd21f inset}
.bdm-note{margin-top:8px;font-size:12px;line-height:1.55;color:rgba(255,255,255,.62)}
.bdm-row{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:9px 2px;border-bottom:1px solid rgba(255,255,255,.08)}
.bdm-switch{position:relative;width:48px;height:27px;border-radius:999px;border:1px solid rgba(255,255,255,.3);background:rgba(255,255,255,.14);cursor:pointer}
.bdm-switch::after{content:'';position:absolute;top:2px;left:2px;width:21px;height:21px;border-radius:50%;background:#fff;transition:transform .15s}
.bdm-switch.on{background:#1f9d62;border-color:#35c985}.bdm-switch.on::after{transform:translateX(21px)}
.bdm-keys{display:grid;grid-template-columns:auto 1fr;gap:5px 14px;font-size:13px;line-height:1.5}
.bdm-keys kbd{font:600 12px ${UI_FONT};padding:1px 8px;border-radius:6px;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.22);white-space:nowrap;justify-self:start}
@media (max-width:520px){.bdm-grid{grid-template-columns:repeat(2,1fr)}}
`;

const KEYS: [string, string][] = [
  ['W A S D', 'Walk / drive'], ['Shift', 'Run / boost'], ['Space', 'Jump / handbrake'], ['F', 'Get in / out of a vehicle'],
  ['Mouse', 'Look (click the screen first)'], ['Wheel', 'Camera zoom'], ['P', 'First-person / driver view'], ['V', 'Free camera (T brings the player there)'],
  ['E / Q', 'Gear up / down'], ['G', 'Auto / manual gearbox'], ['I', 'Engine curve'], ['R', 'Flip the vehicle upright'], ['H', 'Horn'],
  ['N', 'Call a vehicle'], ['\\', 'Day / night mode'], ['M', 'Sound on / off'], ['Tab', 'This menu'], ['F3', 'Debug overlay (chunks, memory, FPS)'],
];

const QUALITY: [QualityChoice, string][] = [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']];
const SHADOWS: [ShadowChoice, string][] = [['auto', 'Auto'], ['off', 'Off'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']];
const TIMES: [TimeMode, string][] = [['cycle', 'Day / night cycle'], ['day', 'Always day'], ['night', 'Always night']];

/** Compact English settings menu (gear button top-left, Tab). */
export class SettingsMenu {
  private overlay = document.createElement('div');
  private gear = document.createElement('button');
  private style = document.createElement('style');
  private open_ = false;
  private relock = false;
  private switches = new Map<string, HTMLElement>();
  private groups: { buttons: Map<string, HTMLElement>; active: () => string }[] = [];
  private shadowNote = document.createElement('div');

  constructor(parent: HTMLElement, private hooks: SettingsHooks, private store: HudSettings, private lockTarget: HTMLElement) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.gear.className = 'bdm-gear';
    this.gear.type = 'button';
    this.gear.textContent = '⚙️';
    this.gear.title = 'Settings (Tab)';
    this.gear.addEventListener('click', () => this.toggle());
    getToolbar(parent).appendChild(this.gear);
    this.overlay.className = 'bdm-overlay';
    this.overlay.addEventListener('click', (e) => { if (e.target === this.overlay) this.close(); });
    this.overlay.appendChild(this.build());
    parent.appendChild(this.overlay);
    window.addEventListener('keydown', this.onKey);
    this.refresh();
  }

  get isOpen(): boolean { return this.open_; }
  toggle(): void { if (this.open_) this.close(); else this.open(); }

  open(): void {
    if (this.open_) return;
    this.open_ = true;
    this.relock = !!document.pointerLockElement;
    if (document.pointerLockElement) document.exitPointerLock();
    this.refresh();
    this.overlay.style.display = 'flex';
    holdUi('settings', true);
  }

  close(): void {
    if (!this.open_) return;
    this.open_ = false;
    this.overlay.style.display = 'none';
    holdUi('settings', false);
    if (this.relock) {
      try {
        const r = (this.lockTarget as HTMLElement & { requestPointerLock(): Promise<void> | void }).requestPointerLock();
        if (r && typeof (r as Promise<void>).catch === 'function') (r as Promise<void>).catch(() => undefined);
      } catch { /* a click on the screen takes the mouse again */ }
    }
    this.relock = false;
  }

  refresh(): void {
    for (const g of this.groups) for (const [id, b] of g.buttons) b.classList.toggle('on', id === g.active());
    this.setSwitch('sound', !this.hooks.getMuted());
    this.setSwitch('debug', this.hooks.getDebug());
    this.setSwitch('perf', this.hooks.getPerf?.() ?? false);
    this.setSwitch('crosshair', this.store.values.crosshair);
    this.setSwitch('umbrella', this.store.values.rainUmbrella);
    const sh = this.hooks.getShadow?.();
    if (sh) this.shadowNote.textContent = sh.choice === 'auto' ? `Auto: shadows are "${SHADOW_NAMES[sh.level]}" now. They drop by themselves if the game is slow.` : `Shadows: ${SHADOW_NAMES[sh.level]}.`;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey);
    this.gear.remove(); this.overlay.remove(); this.style.remove();
  }

  private onKey = (e: KeyboardEvent): void => {
    if (e.code === 'Escape' && this.open_) { this.close(); e.preventDefault(); }
  };

  private setSwitch(id: string, on: boolean): void { this.switches.get(id)?.classList.toggle('on', on); }

  private build(): HTMLElement {
    const panel = document.createElement('div');
    panel.className = 'bdm-panel';
    const head = document.createElement('div');
    head.className = 'bdm-head';
    head.innerHTML = '<div class="bdm-title">Settings</div>';
    const close = document.createElement('button');
    close.className = 'bdm-close'; close.textContent = 'Close (Esc)';
    close.addEventListener('click', () => this.close());
    head.appendChild(close);
    panel.appendChild(head);

    const section = (title: string): HTMLElement => {
      const s = document.createElement('div');
      s.className = 'bdm-sec';
      s.innerHTML = `<h3>${title}</h3>`;
      panel.appendChild(s);
      return s;
    };
    const choices = <T extends string>(sec: HTMLElement, list: [T, string][], active: () => T, pick: (v: T) => void, cols?: number): void => {
      const grid = document.createElement('div');
      grid.className = 'bdm-grid';
      if (cols) grid.style.gridTemplateColumns = `repeat(${cols},1fr)`;
      const buttons = new Map<string, HTMLElement>();
      for (const [id, label] of list) {
        const b = document.createElement('button');
        b.className = 'bdm-btn'; b.textContent = label;
        b.addEventListener('click', () => { pick(id); this.refresh(); });
        grid.appendChild(b);
        buttons.set(id, b);
      }
      sec.appendChild(grid);
      this.groups.push({ buttons, active });
    };
    const toggle = (sec: HTMLElement, id: string, label: string, get: () => boolean, set: (v: boolean) => void): void => {
      const row = document.createElement('div');
      row.className = 'bdm-row';
      row.innerHTML = `<span>${label}</span>`;
      const sw = document.createElement('button');
      sw.className = 'bdm-switch';
      sw.addEventListener('click', () => { set(!get()); this.refresh(); });
      row.appendChild(sw);
      sec.appendChild(row);
      this.switches.set(id, sw);
    };

    const time = section('Time of day');
    choices(time, TIMES, () => this.hooks.getTimeMode(), (m) => this.hooks.setTimeMode(m), 3);

    const gfx = section('Graphics quality');
    choices(gfx, QUALITY, () => currentChoice(), (c) => { setQualityChoice(c); this.note(gfx, 'Saved. The new quality is used after you reload the page.'); });

    const sh = section('Shadows');
    choices(sh, SHADOWS, () => this.hooks.getShadow?.().choice ?? 'auto', (c) => this.hooks.setShadow?.(c), 5);
    this.shadowNote.className = 'bdm-note';
    sh.appendChild(this.shadowNote);

    const misc = section('Options');
    toggle(misc, 'sound', 'Sound', () => !this.hooks.getMuted(), (v) => this.hooks.setMuted(!v));
    toggle(misc, 'crosshair', 'Crosshair', () => this.store.values.crosshair, (v) => this.store.set('crosshair', v));
    toggle(misc, 'umbrella', 'Umbrella in the rain', () => this.store.values.rainUmbrella, (v) => this.store.set('rainUmbrella', v));
    toggle(misc, 'debug', 'Debug overlay (F3)', () => this.hooks.getDebug(), (v) => this.hooks.setDebug(v));
    toggle(misc, 'perf', 'Performance panel (F2)', () => this.hooks.getPerf?.() ?? false, (v) => this.hooks.setPerf?.(v));

    const keys = section('Controls');
    const kg = document.createElement('div');
    kg.className = 'bdm-keys';
    for (const [k, d] of KEYS) kg.innerHTML += `<kbd>${k}</kbd><span>${d}</span>`;
    keys.appendChild(kg);
    return panel;
  }

  private note(sec: HTMLElement, text: string): void {
    let n = sec.querySelector('.bdm-note') as HTMLElement | null;
    if (!n) { n = document.createElement('div'); n.className = 'bdm-note'; sec.appendChild(n); }
    n.textContent = text;
  }
}
