import * as THREE from 'three';
import { WindUniforms } from './wind';

export interface TerrainShaderUniforms {
  uCloudTime: { value: number };
  uCloudCoverage: { value: number };
  uWaterLevel: { value: number };
  uSunDir: { value: THREE.Vector3 };
}

/**
 * Generates a subtle tileable micro-grain bump texture on canvas so terrain
 * close-ups retain crisp tactile relief without heavy geometry subdivision.
 */
export function createTerrainDetailBump(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  let seed = 4201;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 100 + Math.floor(rand() * 110);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  return tex;
}

/**
 * Real GLSL Splat Mapping material built on MeshStandardMaterial via onBeforeCompile.
 * Blends 6 physical terrain layers (sand, grass, mud, gravel, rock, snow) using
 * world elevation, slope normal, arid desert mask, and procedural noise, plus
 * drifting volumetric cloud shadows across the ground.
 */
export function createSplatTerrainMaterial(
  terrainUniforms: TerrainShaderUniforms,
  wind: WindUniforms,
  bumpMap: THREE.CanvasTexture
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.02,
    bumpMap,
    bumpScale: 0.16,
  });

  mat.customProgramCacheKey = () => 'solstice_splat_terrain_v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uCloudTime = terrainUniforms.uCloudTime;
    shader.uniforms.uCloudCoverage = terrainUniforms.uCloudCoverage;
    shader.uniforms.uWaterLevel = terrainUniforms.uWaterLevel;
    shader.uniforms.uWindDir = wind.uWindDir;

    shader.vertexShader =
      `varying vec3 vSplatWorldPos;\nvarying vec3 vSplatWorldNorm;\n` + shader.vertexShader;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      `
      #include <worldpos_vertex>
      vec4 splatWp = modelMatrix * vec4(transformed, 1.0);
      vSplatWorldPos = splatWp.xyz;
      vSplatWorldNorm = normalize(mat3(modelMatrix) * objectNormal);
      `
    );

    shader.fragmentShader =
      `
      uniform float uCloudTime;
      uniform float uCloudCoverage;
      uniform float uWaterLevel;
      uniform vec2 uWindDir;
      varying vec3 vSplatWorldPos;
      varying vec3 vSplatWorldNorm;

      float splatHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float splatNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(splatHash(i + vec2(0.0, 0.0)), splatHash(i + vec2(1.0, 0.0)), u.x),
          mix(splatHash(i + vec2(0.0, 1.0)), splatHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float splatFbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 3; i++) {
          v += a * splatNoise(p);
          p *= 2.04;
          a *= 0.5;
        }
        return v;
      }
      ` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
      #include <color_fragment>
      vec2 wpXZ = vSplatWorldPos.xz;
      float h = vSplatWorldPos.y;
      float slope = 1.0 - clamp(vSplatWorldNorm.y, 0.0, 1.0);

      float nMacro = splatFbm(wpXZ * 0.014);
      float nFine = splatFbm(wpXZ * 0.12);
      float nMicro = splatNoise(wpXZ * 0.55);

      // Rich linear-space biome palettes (prevents washed-out sRGB brightening under ACES)
      vec3 cSand   = mix(vec3(0.52, 0.41, 0.25), vec3(0.42, 0.32, 0.19), nFine);
      vec3 cMud    = mix(vec3(0.14, 0.10, 0.06), vec3(0.09, 0.06, 0.04), nMicro);
      vec3 cGrass  = mix(vec3(0.09, 0.19, 0.05), vec3(0.16, 0.27, 0.07), nMacro * 0.7 + nFine * 0.3);
      vec3 cDesert = mix(vec3(0.46, 0.21, 0.11), vec3(0.32, 0.13, 0.07), nFine);
      vec3 cGravel = mix(vec3(0.20, 0.18, 0.15), vec3(0.13, 0.12, 0.10), nMicro);
      vec3 cRock   = mix(vec3(0.14, 0.13, 0.12), vec3(0.08, 0.075, 0.07), nFine);
      vec3 cSnow   = mix(vec3(0.68, 0.74, 0.82), vec3(0.56, 0.63, 0.73), nMicro * 0.5);

      // Start with grass
      vec3 splatCol = cGrass;

      // Arid redrock desert transition on east Redrock Canyon (x > 260, z < 260)
      float desertMask = smoothstep(240.0, 420.0, wpXZ.x + nMacro * 65.0) * (1.0 - smoothstep(180.0, 340.0, wpXZ.y));
      splatCol = mix(splatCol, cDesert, desertMask);

      // Urban downtown concrete/asphalt apron blend
      float cityX = 1.0 - smoothstep(98.0, 128.0, abs(wpXZ.x));
      float cityZ = smoothstep(-152.0, -126.0, wpXZ.y) * (1.0 - smoothstep(32.0, 62.0, wpXZ.y));
      float cityMask = cityX * cityZ * (1.0 - smoothstep(0.18, 0.35, slope));
      vec3 cUrban = mix(vec3(0.11, 0.12, 0.14), vec3(0.16, 0.17, 0.19), nMicro);
      splatCol = mix(splatCol, cUrban, cityMask * 0.9);

      // Gravel band on foothills & dry slopes
      float gravelMask = smoothstep(18.0, 32.0, h + nMacro * 8.0) * (1.0 - desertMask * 0.5);
      splatCol = mix(splatCol, cGravel, gravelMask * 0.65);

      // Mud / wet sand right along the shoreline
      float wetShore = 1.0 - smoothstep(uWaterLevel - 0.6, uWaterLevel + 1.25, h);
      float sandBand = 1.0 - smoothstep(uWaterLevel + 1.5, uWaterLevel + 4.4 + nMacro * 1.4, h);
      splatCol = mix(splatCol, cSand, clamp(sandBand * (1.0 - cityMask * 0.8), 0.0, 1.0));
      splatCol = mix(splatCol, cMud, wetShore * 0.52);

      // Steep rock cliff splat layer
      float rockMask = smoothstep(0.19, 0.41, slope + (nFine - 0.5) * 0.09);
      splatCol = mix(splatCol, cRock, rockMask);

      // Snow cap on alpine peaks above 52m (less snow on steep cliff faces)
      float snowLine = 52.0 + nMacro * 11.0;
      float snowMask = smoothstep(snowLine - 6.0, snowLine + 9.0, h) * (1.0 - smoothstep(0.36, 0.58, slope));
      splatCol = mix(splatCol, cSnow, snowMask);

      // Subtle contact darkening inside underwater seabed
      float under = smoothstep(uWaterLevel + 0.1, uWaterLevel - 5.5, h);
      splatCol = mix(splatCol, splatCol * vec3(0.45, 0.62, 0.7), under * 0.75);

      // Drifting volumetric cloud shadow projection on terrain
      vec2 shadowUV = wpXZ * 0.0042 - uWindDir * uCloudTime * 0.012;
      float cShadow = splatFbm(shadowUV);
      float shadowMask = smoothstep(0.56 - uCloudCoverage * 0.25, 0.78 - uCloudCoverage * 0.2, cShadow);
      splatCol *= mix(1.0, 0.68, shadowMask * (0.4 + uCloudCoverage * 0.5));

      diffuseColor.rgb = splatCol;
      `
    );
  };

  return mat;
}
