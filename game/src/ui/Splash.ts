import { UI_FONT } from './theme';
import { txt } from '../i18n';

/**
 * Start screen: "Welcome to Bangladesh" on a green field with the red sun disc of the flag, a thin progress bar while the engine loads,
 * then a fade-out. Pure DOM + CSS, so it keeps animating while the engine is busy.
 */
const HOLD_AFTER_INTRO_MS = 1800;
const INTRO_MS = 1800;
const FADE_OUT_MS = 700;

const CSS = `
.bds-root{position:fixed;inset:0;z-index:99999;display:flex;flex-direction:column;align-items:center;justify-content:center;
  background:radial-gradient(ellipse at 50% 45%,#0b7a57 0%,#006a4e 55%,#00432f 100%);overflow:hidden;color:#fff;
  font-family:${UI_FONT};transition:opacity ${FADE_OUT_MS}ms ease,transform ${FADE_OUT_MS}ms ease;}
.bds-root.bds-out{opacity:0;transform:scale(1.05);pointer-events:none;}
.bds-sun{position:absolute;left:50%;top:44%;width:34vmin;height:34vmin;margin:-17vmin 0 0 -17vmin;border-radius:50%;background:#f42a41;
  box-shadow:0 0 90px rgba(244,42,65,.55);opacity:0;transform:scale(.6);animation:bds-sun 1.4s cubic-bezier(.2,1.2,.4,1) .15s forwards;}
.bds-welcome{position:relative;margin-top:40vmin;font-size:clamp(14px,2.4vmin,22px);letter-spacing:.35em;text-transform:uppercase;opacity:0;animation:bds-fade .8s ease .9s forwards;}
.bds-title{position:relative;font-size:clamp(40px,10vmin,96px);font-weight:800;letter-spacing:.04em;opacity:0;transform:translateY(14px);animation:bds-rise .9s ease 1.1s forwards;text-shadow:0 4px 24px rgba(0,0,0,.35);}
.bds-tag{position:relative;margin-top:6px;font-size:clamp(13px,2vmin,18px);opacity:0;animation:bds-fade .8s ease 1.5s forwards;color:rgba(255,255,255,.85);}
.bds-bar{position:relative;margin-top:4vh;width:min(46vw,340px);height:4px;border-radius:4px;background:rgba(255,255,255,.2);overflow:hidden;opacity:0;animation:bds-fade .6s ease 1.3s forwards;}
.bds-fill{position:absolute;inset:0;background:#fff;transform:scaleX(.04);transform-origin:left center;transition:transform .5s ease;}
.bds-label{position:relative;margin-top:10px;font-size:13px;color:rgba(255,255,255,.8);opacity:0;animation:bds-fade .6s ease 1.4s forwards;}
@keyframes bds-fade{to{opacity:1}}
@keyframes bds-rise{to{opacity:1;transform:none}}
@keyframes bds-sun{to{opacity:1;transform:scale(1)}}
`;

export class Splash {
  private root = document.createElement('div');
  private fill: HTMLElement;
  private label: HTMLElement;
  private style = document.createElement('style');
  /** Resolves when the intro animation has played (the engine is started in parallel). */
  readonly introDone: Promise<void>;

  constructor() {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = 'bds-root';
    this.root.innerHTML = `<div class="bds-sun"></div><div class="bds-welcome">${txt.welcome.replace(/ Bangladesh$/, '')}</div><div class="bds-title">${txt.title}</div><div class="bds-tag">${txt.tagline}</div><div class="bds-bar"><div class="bds-fill"></div></div><div class="bds-label">Loading...</div>`;
    document.body.appendChild(this.root);
    this.fill = this.root.querySelector('.bds-fill') as HTMLElement;
    this.label = this.root.querySelector('.bds-label') as HTMLElement;
    this.introDone = new Promise((res) => window.setTimeout(res, INTRO_MS + HOLD_AFTER_INTRO_MS));
  }

  setStage(p: number, text: string): void {
    this.fill.style.transform = `scaleX(${Math.max(0.04, Math.min(1, p))})`;
    this.label.textContent = text;
  }

  async finish(): Promise<void> {
    this.setStage(1, 'Ready!');
    await new Promise((r) => window.setTimeout(r, 250));
    this.root.classList.add('bds-out');
    await new Promise((r) => window.setTimeout(r, FADE_OUT_MS));
    this.dispose();
  }

  dispose(): void {
    this.root.remove();
    this.style.remove();
  }
}
