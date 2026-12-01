# Architecture (B0)
main.ts -> Splash ("Welcome to Bangladesh") -> core/Engine.ts (create, warmUp, firstChunksReady, start).
Engine owns: renderer, Environment (sky, sun, day/night), WorldManager (streaming), Player, VehicleManager, CameraController (orbit / first person / driver / free-fly), InputManager, HUD, VehicleHUD, WeatherSystem, SettingsMenu, DebugPanel, GameLoop (fixed 60 Hz physics + render).
World space: x east, z south, y up, metres. Floating origin: scene root is shifted so local coordinates stay small; `world = origin + local`.
WorldManager (world/): chunk grid (WorldGrid), LOD selection (LOD), velocity-based preloading, budgeted chunk building, disposal, far ground, stats for the debug overlay. Emits `chunk:loaded` / `chunk:unloaded` on the bus; TerrainPhysics (terrain/) listens and keeps Rapier heightfield colliders for nearby chunks.
Terrain API used everywhere: heightAt(x,z), sample(x,z,out{h,water,fx,fz}), makeSample(), surfaceAt(x,z). Implemented by BdTerrain (placeholder).
Config: core/Config.ts (all numbers), core/Quality.ts (presets), i18n/en.ts (all text).
