import type { Engine } from './core/Engine';
import { txt } from './i18n';
import { Splash } from './ui/Splash';
import { initQuality } from './core/Quality';
import { trackAudioContexts } from './core/Lifecycle';
import { bootMark, bootReport } from './core/BootTimer';

const container = document.getElementById('app');
if (!container) throw new Error('#app element not found');

// Graphics preset (phone / tablet / PC): must run BEFORE the engine modules are imported (they read LOD, shadow and fog numbers).
initQuality();

// "Welcome to Bangladesh" shows immediately and stays until the engine is ready.
const splash = new Splash();

// Remember every AudioContext the game creates (so they can be paused while the tab is hidden); must run before any game code.
trackAudioContexts();

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 30)); // lets the browser paint the new splash progress

// The engine chunk starts downloading at once (overlapping with the intro); Engine.prepare() starts the Rapier WASM.
const prepared = import('./core/Engine').then(({ Engine }) => {
  splash.setStage(0.3, 'Loading physics...');
  return { Engine, prep: Engine.prepare() };
});

Promise.all([prepared, splash.introDone])
  .then(async ([{ Engine, prep }]) => {
    await prep.ready;
    splash.setStage(0.45, 'Building the world...');
    await tick();
    const engine = await Engine.create(container, prep);
    splash.setStage(0.65, 'Compiling shaders...');
    await tick();
    await engine.warmUp().catch(() => undefined);
    splash.setStage(0.82, 'Loading the map...');
    engine.start();
    await engine.firstChunksReady();
    bootMark('first terrain chunks in');
    bootReport();
    void splash.finish();
    return engine;
  })
  .then((engine) => {
    // Dev only: handy in the browser console, e.g. __engine.world.stats
    if (import.meta.env.DEV) (window as unknown as { __engine: Engine }).__engine = engine;
  })
  .catch((err) => {
    splash.dispose();
    console.error(err);
    container.innerHTML = `<pre style="color:#f88;padding:16px">${txt.errors.engineFailed}:\n${String(err)}</pre>`;
  });
