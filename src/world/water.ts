import * as THREE from 'three';
import { getTerrainHeight } from './noise';
import { WATER_LEVEL, WORLD_HALF_SIZE } from './types';

export interface OceanSystem {
  mesh: THREE.Mesh;
  uniforms: {
    uTime: { value: number };
    uWaveHeight: { value: number };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uSkyHorizon: { value: THREE.Color };
    uSkyZenith: { value: THREE.Color };
    uFogColor: { value: THREE.Color };
    uFogDensity: { value: number };
    uStorminess: { value: number };
  };
  sampleWaveHeight: (x: number, z: number, time: number, waveScale: number) => number;
}

/**
 * Generates a compact world heightmap DataTexture so the water shader can render
 * authentic shallow-water turquoise refraction tinting and animated shoreline foam
 * without requiring expensive multi-pass render targets.
 */
function buildShoreHeightTexture(size = 128): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let iz = 0; iz < size; iz++) {
    const vz = (iz / (size - 1)) * 2 - 1;
    const z = vz * WORLD_HALF_SIZE;
    for (let ix = 0; ix < size; ix++) {
      const vx = (ix / (size - 1)) * 2 - 1;
      const x = vx * WORLD_HALF_SIZE;
      const h = getTerrainHeight(x, z);
      // Map [-16, +16] -> [0, 255]
      const enc = Math.max(0, Math.min(255, Math.round(((h + 16) / 32) * 255)));
      const idx = (iz * size + ix) * 4;
      data[idx] = enc;
      data[idx + 1] = enc;
      data[idx + 2] = enc;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function createOceanSystem(): OceanSystem {
  const heightTex = buildShoreHeightTexture(256);

  const uniforms = {
    uTime: { value: 0 },
    uWaveHeight: { value: 0.9 },
    uSunDir: { value: new THREE.Vector3(0.55, 0.52, -0.65).normalize() },
    uSunColor: { value: new THREE.Color('#fff2d4') },
    uSkyHorizon: { value: new THREE.Color('#a9cbe4') },
    uSkyZenith: { value: new THREE.Color('#2c639c') },
    uFogColor: { value: new THREE.Color('#a9cbe4') },
    uFogDensity: { value: 0.00058 },
    uStorminess: { value: 0 },
    uHeightMap: { value: heightTex },
    uWorldHalf: { value: WORLD_HALF_SIZE },
  };

  const geo = new THREE.PlaneGeometry(7200, 7200, 140, 140);
  geo.rotateX(-Math.PI / 2);

  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      uniform float uTime;
      uniform float uWaveHeight;
      varying vec3 vWorldPos;
      varying float vWaveCrest;

      void main() {
        vec3 p = position;
        float t = uTime;
        float w1 = sin(p.x * 0.045 + p.z * 0.032 + t * 1.35) * 0.48;
        float w2 = sin(p.x * -0.029 + p.z * 0.068 + t * 1.85) * 0.28;
        float w3 = sin(p.x * 0.095 - p.z * 0.078 + t * 2.45) * 0.14;
        float disp = (w1 + w2 + w3) * uWaveHeight;
        p.y += disp;
        vWaveCrest = clamp((disp / max(0.35, uWaveHeight)) * 0.5 + 0.5, 0.0, 1.0);
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uWaveHeight;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSkyZenith;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uStorminess;
      uniform sampler2D uHeightMap;
      uniform float uWorldHalf;

      varying vec3 vWorldPos;
      varying float vWaveCrest;

      void main() {
        // Reconstruct terrain depth from packed world heightmap
        vec2 hUv = clamp(vWorldPos.xz / (2.0 * uWorldHalf) + 0.5, 0.0, 1.0);
        float terrainH = texture2D(uHeightMap, hUv).r * 32.0 - 16.0;
        float depth = max(0.0, -terrainH);

        // Analytical multi-octave ripple normal
        vec2 q = vWorldPos.xz;
        float t = uTime;
        float nx = cos(q.x * 0.08 + q.y * 0.04 + t * 1.5) * 0.14
                 + cos(q.x * 0.21 - q.y * 0.17 + t * 2.6) * 0.08
                 + sin(q.x * 0.43 + q.y * 0.37 - t * 3.1) * 0.04;
        float nz = sin(q.x * 0.05 + q.y * 0.09 + t * 1.7) * 0.14
                 + sin(q.x * -0.18 + q.y * 0.23 + t * 2.3) * 0.08
                 + cos(q.x * 0.39 - q.y * 0.41 + t * 2.8) * 0.04;
        vec3 N = normalize(vec3(-nx * (0.65 + uWaveHeight * 0.55), 1.0, -nz * (0.65 + uWaveHeight * 0.55)));
        vec3 V = normalize(cameraPosition - vWorldPos);

        // Fresnel reflection blending sky gradient
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.4);
        vec3 R = reflect(-V, N);
        vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, clamp(R.y * 1.8, 0.0, 1.0));

        // Depth-based water absorption (turquoise shallows -> deep oceanic blue)
        vec3 shallowCol = mix(vec3(0.08, 0.52, 0.56), vec3(0.16, 0.28, 0.32), uStorminess);
        vec3 deepCol    = mix(vec3(0.02, 0.15, 0.29), vec3(0.04, 0.09, 0.13), uStorminess);
        float shallowMix = exp(-depth * 0.22);
        vec3 baseWater = mix(deepCol, shallowCol, shallowMix);

        // Specular sun shimmer
        vec3 H = normalize(uSunDir + V);
        float spec = pow(max(dot(N, H), 0.0), 160.0) * (1.2 - uStorminess * 0.7);
        float broadSpec = pow(max(dot(N, H), 0.0), 18.0) * 0.14 * (1.0 - uStorminess * 0.5);

        // Animated shoreline & crest foam
        float shoreBand = 1.0 - smoothstep(0.15, 2.35, depth);
        float foamWave = sin(depth * 3.8 - t * 2.9 + sin(q.x * 0.2 + q.y * 0.2) * 1.4) * 0.5 + 0.5;
        float shoreFoam = shoreBand * smoothstep(0.32, 0.78, foamWave + 0.28) * 0.85;
        float crestFoam = smoothstep(0.76, 0.98, vWaveCrest) * (0.2 + uStorminess * 0.45);
        float foam = clamp(shoreFoam + crestFoam, 0.0, 1.0);

        vec3 color = mix(baseWater, skyRefl, clamp(0.16 + fresnel * 0.76, 0.0, 0.92));
        color += uSunColor * (spec * 1.65 + broadSpec);
        color = mix(color, vec3(0.92, 0.95, 0.98) * mix(0.95, 0.65, uStorminess), foam);

        // Transparency fades cleanly along wet beach edge
        float alpha = clamp(0.72 + (1.0 - shallowMix) * 0.22 + fresnel * 0.15 + foam * 0.22, 0.0, 0.96);
        alpha *= smoothstep(0.0, 0.45, depth + 0.18);

        // Exponential horizon fog continuity
        float dist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
        color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(color, alpha);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = WATER_LEVEL;
  mesh.receiveShadow = true;
  mesh.renderOrder = 2;

  const sampleWaveHeight = (x: number, z: number, time: number, waveScale: number): number => {
    const w1 = Math.sin(x * 0.045 + z * 0.032 + time * 1.35) * 0.48;
    const w2 = Math.sin(x * -0.029 + z * 0.068 + time * 1.85) * 0.28;
    const w3 = Math.sin(x * 0.095 - z * 0.078 + time * 2.45) * 0.14;
    return WATER_LEVEL + (w1 + w2 + w3) * waveScale;
  };

  return { mesh, uniforms, sampleWaveHeight };
}
