import * as THREE from 'three';
import { getGroundTextures, disposeGroundTextures, type GroundTextures } from './GroundTextures';
import { patchWet } from '../weather/WetSurface';

/**
 * GROUND LOOK (Step T1). Procedural terrain shading with painted ground textures (grass blades, soil with pebbles, layered rock, rippled sand);
 * no texture files. Built on MeshLambertMaterial, so the sun, shadows, fog and the rain-wet patch of three.js keep working.
 *
 * Per-vertex input (attribute `aGround`, written by WorldManager.buildChunk):
 *   x = river / river-bank cover 0..1 (silt)     y = road weight 0..1 (gravel shoulder; the asphalt ribbon is a separate mesh)
 *   z = hill height above the plain in metres (forest on hills, bare rock on the high steep parts)
 * Everything else comes from the world height (vWPos.y), the slope and noise sampled at ABSOLUTE world x / z (stable when the floating origin moves).
 * Bangladesh has no snow and no dry highland: hills are forest green.
 */
const VERT_HEADER = /* glsl */ `
attribute vec3 aGround;
varying vec3 vGround;
varying vec3 vWPos;
varying vec3 vWNrm;
`;

const VERT_BODY = /* glsl */ `
vGround = aGround;
vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vWNrm = normalize(mat3(modelMatrix) * normal);
`;

export const GROUND_FRAG_HEADER = /* glsl */ `
varying vec3 vGround;
varying vec3 vWPos;
varying vec3 vWNrm;
uniform vec2 uOrigin;
uniform sampler2D uGrassTex;
uniform sampler2D uDirtTex;
uniform sampler2D uRockTex;
uniform sampler2D uSandTex;
uniform vec3 uGrassMean;
uniform vec3 uDirtMean;
uniform vec3 uRockMean;
uniform vec3 uSandMean;
uniform float uWaterY;      // water surface height near the player (sea level when there is no river / sea around)
uniform float uCaustic;     // 0 = no caustics (water quality low), 1 = full
uniform float uCausticTime;
uniform vec2 uWaterCam;     // camera x,z (local): river caustics only show near the camera

// Moving light net on the river / sea bed: sun light focused by the waves (tileable, about 18 m per tile).
float bdCaustic(vec2 uv, float t) {
  vec2 p = mod(uv * 0.35, 6.2831853) - 250.0;
  vec2 i = p;
  float c = 1.0;
  float inten = 0.005;
  for (int n = 0; n < 4; n++) {
    float tt = t * (1.0 - (3.5 / float(n + 1)));
    i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    c += 1.0 / length(vec2(p.x / (sin(i.x + tt) / inten), p.y / (cos(i.y + tt) / inten)));
  }
  c /= 4.0;
  c = 1.17 - pow(c, 1.4);
  return clamp(pow(abs(c), 8.0), 0.0, 1.5);
}

// Texture DETAIL = texture colour / its average, sampled at two scales (so the tile repeat is not visible).
vec3 bdDetail(sampler2D t, vec3 mean, vec2 p, float s1, float s2) {
  vec3 a = texture2D(t, p / s1).rgb / mean;
  vec3 b = texture2D(t, p / s2 + vec2(0.37, 0.61)).rgb / mean;
  return a * mix(vec3(1.0), b, 0.65);
}
// Rock on slopes: triplanar so the strata do not stretch on steep faces.
vec3 bdRockDetail(vec3 p, vec3 n) {
  vec3 w = pow(abs(n), vec3(4.0));
  w /= (w.x + w.y + w.z);
  vec3 a = (texture2D(uRockTex, p.yz / 5.0).rgb * w.x + texture2D(uRockTex, p.zx / 5.0).rgb * w.y + texture2D(uRockTex, p.xy / 5.0).rgb * w.z) / uRockMean;
  vec3 b = (texture2D(uRockTex, p.yz / 19.0 + 0.3).rgb * w.x + texture2D(uRockTex, p.zx / 19.0 + 0.3).rgb * w.y + texture2D(uRockTex, p.xy / 19.0 + 0.3).rgb * w.z) / uRockMean;
  return a * mix(vec3(1.0), b, 0.6);
}
float bdHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float bdNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = bdHash(i);
  float b = bdHash(i + vec2(1.0, 0.0));
  float c = bdHash(i + vec2(0.0, 1.0));
  float d = bdHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float bdTriNoise(vec3 p, vec3 n, float s) {
  vec3 w = pow(abs(n), vec3(4.0));
  w /= (w.x + w.y + w.z);
  return bdNoise(p.yz * s) * w.x + bdNoise(p.zx * s) * w.y + bdNoise(p.xy * s) * w.z;
}
`;

export const GROUND_FRAG_COLOR = /* glsl */ `
{
  vec3 nrm = normalize(vWNrm);
  float h = vWPos.y;
  vec2 ap = vWPos.xz + uOrigin;
  vec3 p3 = vec3(ap.x, h, ap.y);
  float nLow = bdNoise(ap * 0.004);
  float nMid = bdNoise(ap * 0.03);
  float nHi  = bdTriNoise(p3, nrm, 0.35);
  float nTri = bdTriNoise(p3, nrm, 0.08);
  float slope = 1.0 - nrm.y;
  float wet = clamp(vGround.x, 0.0, 1.0);
  float hill = vGround.z;

  // fields / meadow: fresh green with yellow-green patches, brown soil showing through in patches
  vec3 grass = mix(vec3(0.24, 0.36, 0.12), vec3(0.40, 0.49, 0.17), nMid * 0.6 + nHi * 0.4);
  grass = mix(grass, vec3(0.50, 0.50, 0.22), smoothstep(0.55, 0.80, bdNoise(ap * 0.05 + 3.1)) * 0.5);
  vec3 soil  = mix(vec3(0.31, 0.23, 0.15), vec3(0.45, 0.34, 0.22), nMid * 0.5 + nHi * 0.5);
  vec3 forest = mix(vec3(0.10, 0.22, 0.08), vec3(0.17, 0.31, 0.11), nMid * 0.6 + nHi * 0.4);
  vec3 rock  = mix(vec3(0.34, 0.32, 0.30), vec3(0.55, 0.51, 0.46), nTri * 0.6 + nHi * 0.4);
  vec3 sand  = mix(vec3(0.72, 0.65, 0.45), vec3(0.80, 0.74, 0.55), nHi);
  vec3 silt  = mix(vec3(0.34, 0.29, 0.19), vec3(0.46, 0.39, 0.27), nMid * 0.5 + nHi * 0.5);
  vec3 gravel = vec3(0.43, 0.40, 0.34);

  float forestAmt = smoothstep(25.0, 110.0, hill);
  vec3 col = mix(grass, forest, forestAmt);
  float soilN = bdNoise(ap * 0.0021 + 7.3) * 0.62 + bdNoise(ap * 0.009 + 1.7) * 0.28 + nHi * 0.10;
  float soilAmt = smoothstep(0.64, 0.84, soilN) * (1.0 - forestAmt);
  col = mix(col, soil, soilAmt * 0.85);
  float slopeSoil = smoothstep(0.05, 0.14, slope) * 0.45 * (1.0 - wet);
  col = mix(col, soil, slopeSoil);
  // bare rock: steep ground on the hills, and the high ridges
  float rockAmt = smoothstep(0.16, 0.34, slope + (nTri - 0.5) * 0.10) * smoothstep(20.0, 80.0, hill);
  rockAmt = max(rockAmt, smoothstep(380.0, 700.0, hill + (nLow - 0.5) * 120.0) * 0.7);
  col = mix(col, rock, rockAmt);
  // beach (a narrow strip above the sea) and the sea floor: rippled sand, dark algae patches, dark blue-green with depth
  float sandAmt = (1.0 - smoothstep(0.3, 1.2 + nMid * 0.8, h)) * (1.0 - wet);
  col = mix(col, sand, sandAmt * (1.0 - rockAmt * 0.6));
  float seaAmt = clamp(0.5 - h * 0.35, 0.0, 1.0);
  {
    float ripple = sin(dot(ap, vec2(0.83, 0.56)) * 2.3 + nMid * 7.0 + nHi * 2.0) * 0.5 + 0.5;
    vec3 seabed = mix(vec3(0.66, 0.58, 0.40), vec3(0.50, 0.43, 0.30), ripple * 0.6 + nHi * 0.4);
    seabed = mix(seabed, vec3(0.28, 0.33, 0.24), smoothstep(0.62, 0.80, bdNoise(ap * 0.045 + 9.0)) * 0.7);
    seabed = mix(seabed, vec3(0.09, 0.2, 0.25), 1.0 - exp(-max(-h, 0.0) * 0.045));
    col = mix(col, seabed, seaAmt * (1.0 - rockAmt * 0.5));
  }
  // river bed and banks: silt
  col = mix(col, silt, wet * (1.0 - seaAmt));
  // gravel shoulder of a road (the asphalt itself is a separate ribbon mesh drawn on top)
  float roadW = smoothstep(0.0, 0.5, vGround.y);
  col = mix(col, gravel + nHi * 0.03, roadW * 0.9);

  // REAL TEXTURE DETAIL (fades out with distance, so far land stays calm and does not shimmer)
  {
    float camDist = distance(vWPos, cameraPosition);
    float strength = 1.0 - smoothstep(700.0, 2400.0, camDist) * 0.85;
    float gNear = 1.0 - smoothstep(10.0, 70.0, camDist);
    vec3 gFine = texture2D(uGrassTex, ap / 5.5).rgb / uGrassMean;
    vec3 gCoarse = texture2D(uGrassTex, ap / 19.0 + vec2(0.37, 0.61)).rgb / uGrassMean;
    vec3 dGrass = mix(vec3(1.0), gFine, 0.7 * gNear) * mix(vec3(1.0), gCoarse, 0.55);
    vec3 dSoil  = bdDetail(uDirtTex, uDirtMean, ap, 3.1, 11.3);
    vec3 dSand  = bdDetail(uSandTex, uSandMean, ap, 2.8, 12.9);
    vec3 dRock  = bdRockDetail(p3, nrm);
    float wSoil = clamp(soilAmt * 0.85 + slopeSoil + roadW * 0.9, 0.0, 1.0);
    vec3 det = mix(dGrass, dSoil, wSoil);
    det = mix(det, dRock, rockAmt);
    det = mix(det, dSand, clamp(sandAmt * (1.0 - rockAmt * 0.6) + wet * 0.7, 0.0, 1.0));
    col *= mix(vec3(1.0), det, strength);
    col = mix(col, col * 0.9, clamp(0.5 - h * 0.25, 0.0, 1.0)); // the wet sea floor stays dark and plain
  }

  col = pow(col, vec3(2.2)); // authored in sRGB-ish values, the shader works in linear
  // CAUSTICS (T4a): moving light net on the bed in 0..20 m of water (daylight only, strength from WaterFX)
  {
    float inW = smoothstep(-0.1, 0.4, uWaterY - h);
    float lakeGate = abs(uWaterY) < 0.5 ? 1.0 : 1.0 - smoothstep(110.0, 180.0, distance(vWPos.xz, uWaterCam));
    float depthW = max(uWaterY - h, 0.0);
    float causticAmt = uCaustic * inW * lakeGate * smoothstep(0.0, 0.6, depthW) * (1.0 - smoothstep(2.0, 20.0, depthW));
    if (causticAmt > 0.002) {
      float cz = bdCaustic(ap, uCausticTime);
      col *= 1.0 + cz * causticAmt * 2.6 * clamp(nrm.y, 0.0, 1.0);
    }
  }
  diffuseColor.rgb = col;
}
`;

export class GroundMaterial {
  readonly material: THREE.MeshLambertMaterial;
  private uOrigin = { value: new THREE.Vector2() };
  private uWaterY = { value: 0 };
  private uCaustic = { value: 0 };
  private uCausticTime = { value: 0 };
  private uWaterCam = { value: new THREE.Vector2() };
  private ground: GroundTextures;

  /** The ground textures are painted on a canvas: not available without a browser (the headless test uses plain vertex colours). */
  static get available(): boolean { return typeof document !== 'undefined'; }

  constructor() {
    this.ground = getGroundTextures();
    const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uOrigin = this.uOrigin;
      shader.uniforms.uWaterY = this.uWaterY;
      shader.uniforms.uCaustic = this.uCaustic;
      shader.uniforms.uCausticTime = this.uCausticTime;
      shader.uniforms.uWaterCam = this.uWaterCam;
      const G = this.ground;
      shader.uniforms.uGrassTex = { value: G.grass };
      shader.uniforms.uDirtTex = { value: G.dirt };
      shader.uniforms.uRockTex = { value: G.rock };
      shader.uniforms.uSandTex = { value: G.sand };
      shader.uniforms.uGrassMean = { value: G.grassMean };
      shader.uniforms.uDirtMean = { value: G.dirtMean };
      shader.uniforms.uRockMean = { value: G.rockMean };
      shader.uniforms.uSandMean = { value: G.sandMean };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\n' + VERT_HEADER)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_BODY);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + GROUND_FRAG_HEADER)
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + GROUND_FRAG_COLOR);
      patchWet(shader, { darken: 0.34, gloss: 0.55, puddle: 0.7, beach: true }); // rain: wet ground, puddles, storm foam on the beach
    };
    m.customProgramCacheKey = () => 'bd-ground-v2-caustic';
    this.material = m;
  }

  /** Absolute world x / z of the floating origin (call every frame or on origin:shift). */
  setOrigin(x: number, z: number): void { this.uOrigin.value.set(x, z); }
  /** Water near the player: surface height, caustic strength 0..1, clock, camera local x / z (see water/Underwater.ts). */
  setWater(waterY: number, caustic: number, time: number, camX: number, camZ: number): void {
    this.uWaterY.value = waterY;
    this.uCaustic.value = caustic;
    this.uCausticTime.value = time * 0.8;
    this.uWaterCam.value.set(camX, camZ);
  }
  setWireframe(on: boolean): void { this.material.wireframe = on; }

  dispose(): void {
    this.material.dispose();
    disposeGroundTextures();
  }
}
