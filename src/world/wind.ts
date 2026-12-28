import * as THREE from 'three';

export interface WindUniforms {
  uWindTime: { value: number };
  uWindStrength: { value: number };
  uWindDir: { value: THREE.Vector2 };
}

export function createWindUniforms(): WindUniforms {
  return {
    uWindTime: { value: 0 },
    uWindStrength: { value: 0.75 },
    uWindDir: { value: new THREE.Vector2(0.82, 0.57).normalize() },
  };
}

/**
 * Extends any MeshStandardMaterial / MeshPhysicalMaterial via onBeforeCompile
 * so foliage canopies, palm fronds, grass tufts, and flags sway realistically
 * with the global wind system while preserving PBR lighting and shadows.
 */
export function applyWindSway(
  material: THREE.MeshStandardMaterial,
  wind: WindUniforms,
  amplitude = 0.28,
  heightStart = 0.4,
  frequency = 1.6
): THREE.MeshStandardMaterial {
  material.customProgramCacheKey = () => `wind_sway_${amplitude.toFixed(2)}_${heightStart.toFixed(2)}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = wind.uWindTime;
    shader.uniforms.uWindStrength = wind.uWindStrength;
    shader.uniforms.uWindDir = wind.uWindDir;

    shader.vertexShader =
      `uniform float uWindTime;\nuniform float uWindStrength;\nuniform vec2 uWindDir;\n` +
      shader.vertexShader;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      vec3 wOrigin = vec3(0.0);
      #ifdef USE_INSTANCING
        wOrigin = instanceMatrix[3].xyz;
      #else
        wOrigin = modelMatrix[3].xyz;
      #endif
      float heightMask = smoothstep(${heightStart.toFixed(3)}, ${(heightStart + 2.8).toFixed(3)}, position.y);
      float phase = uWindTime * ${frequency.toFixed(3)} + wOrigin.x * 0.14 + wOrigin.z * 0.11 + position.x * 0.8;
      float gust = sin(phase) + 0.42 * sin(phase * 2.3 + 1.7);
      float swayAmt = gust * ${amplitude.toFixed(3)} * uWindStrength * heightMask;
      transformed.x += uWindDir.x * swayAmt;
      transformed.z += uWindDir.y * swayAmt;
      transformed.y -= abs(swayAmt) * 0.08;
      `
    );
  };
  return material;
}
