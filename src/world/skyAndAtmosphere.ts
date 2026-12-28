import * as THREE from 'three';
import { WeatherMode } from './types';

export interface AtmosphereState {
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  skyZenith: THREE.Color;
  skyHorizon: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  cloudCoverage: number;
  storminess: number;
  nightFactor: number;
}

export interface SkySystem {
  mesh: THREE.Mesh;
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  fillLight: THREE.DirectionalLight;
  update: (
    timeOfDay: number,
    weather: WeatherMode,
    elapsed: number,
    windStrength: number,
    cameraPos: THREE.Vector3
  ) => AtmosphereState;
}

/**
 * Physically-inspired Rayleigh + Mie atmospheric scattering sky dome paired
 * with animated multi-octave volumetric cloud strata and synchronized lighting.
 */
export function createSkySystem(scene: THREE.Scene, isSoftwareGl: boolean): SkySystem {
  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.4, 0.5, -0.6).normalize() },
    uZenithColor: { value: new THREE.Color('#1e5799') },
    uHorizonColor: { value: new THREE.Color('#a6cae4') },
    uSunColor: { value: new THREE.Color('#fff2d2') },
    uCloudCoverage: { value: 0.42 },
    uStorminess: { value: 0.0 },
    uWindSpeed: { value: 0.8 },
    uNightFactor: { value: 0.0 },
  };

  const skyGeo = new THREE.SphereGeometry(4600, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uZenithColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunColor;
      uniform float uCloudCoverage;
      uniform float uStorminess;
      uniform float uWindSpeed;
      uniform float uNightFactor;

      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float sum = 0.0;
        float amp = 0.52;
        for (int i = 0; i < 4; i++) {
          sum += amp * noise(p);
          p *= 2.07;
          amp *= 0.48;
        }
        return sum;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float elev = max(dir.y, 0.0);

        // Rayleigh vertical atmospheric scattering gradient
        vec3 sky = mix(uHorizonColor, uZenithColor, pow(elev, 0.58));

        // Mie forward scattering sunset/sunrise halo around sun disk
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        float mieHalo = pow(sunDot, 12.0) * (1.0 - uStorminess * 0.72) * (1.0 - uNightFactor * 0.65);
        float sunDisk = smoothstep(0.9982, 0.9994, sunDot) * (1.0 - uStorminess * 0.92);
        sky += uSunColor * mieHalo * 0.46;
        sky += uSunColor * sunDisk * 2.4;

        // Warm horizon sunset band when sun is low
        float lowSun = smoothstep(0.45, 0.02, abs(uSunDir.y));
        float horizonBand = exp(-elev * 6.5) * lowSun * (1.0 - uStorminess * 0.65);
        sky += vec3(0.92, 0.42, 0.16) * horizonBand * (0.28 + 0.55 * pow(sunDot, 2.0));

        // Starfield on clear nights
        if (uNightFactor > 0.15 && dir.y > 0.05) {
          float starGrid = hash(floor(dir.xz / max(0.08, dir.y) * 180.0));
          float stars = smoothstep(0.9965, 0.9998, starGrid) * uNightFactor * smoothstep(0.05, 0.35, dir.y);
          sky += vec3(0.85, 0.92, 1.0) * stars * (1.0 - uStorminess * 0.9);
        }

        // Volumetric multi-layer animated cloud dome
        if (dir.y > 0.015) {
          vec2 cloudUv = dir.xz / (dir.y + 0.19) * 1.15;
          cloudUv += vec2(uTime * 0.018 * uWindSpeed, uTime * 0.008 * uWindSpeed);

          float baseShape = fbm(cloudUv);
          float detailShape = fbm(cloudUv * 2.35 - vec2(uTime * 0.012, 0.0));
          float density = smoothstep(0.66 - uCloudCoverage * 0.34, 0.88 - uCloudCoverage * 0.16, baseShape * 0.78 + detailShape * 0.32);

          // Sample shifted toward sun for self-shadowed volumetric relief & silver lining
          vec2 sunStep = normalize(uSunDir.xz + vec2(0.001)) * 0.16;
          float litSample = fbm(cloudUv + sunStep);
          float selfLit = clamp(1.0 - (litSample - baseShape) * 2.4, 0.2, 1.0);

          vec3 cloudBright = mix(vec3(0.98, 0.98, 1.0), uSunColor * 1.15, 0.36);
          cloudBright = mix(cloudBright, vec3(0.36, 0.41, 0.48), uStorminess * 0.78);
          cloudBright = mix(cloudBright, vec3(0.18, 0.22, 0.32), uNightFactor * 0.75);

          vec3 cloudShadow = mix(vec3(0.56, 0.64, 0.76), vec3(0.16, 0.19, 0.25), uStorminess * 0.8);
          cloudShadow = mix(cloudShadow, vec3(0.07, 0.09, 0.15), uNightFactor * 0.82);

          vec3 cloudColor = mix(cloudShadow, cloudBright, selfLit);
          // Forward scatter silver lining near the sun
          cloudColor += uSunColor * pow(sunDot, 7.0) * (1.0 - density * 0.45) * 0.38 * (1.0 - uStorminess * 0.6);

          float horizonFade = smoothstep(0.015, 0.18, dir.y);
          sky = mix(sky, cloudColor, density * horizonFade * (0.72 + uStorminess * 0.22));
        }

        // Ground bounce below horizon
        if (dir.y < 0.0) {
          sky = mix(uHorizonColor, uHorizonColor * 0.42, clamp(-dir.y * 4.0, 0.0, 1.0));
        }

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(skyGeo, skyMat);
  mesh.frustumCulled = false;
  scene.add(mesh);

  // Balanced 3-point warm/cool outdoor rig (single shadow caster)
  const sunLight = new THREE.DirectionalLight('#fff1d0', 2.4);
  sunLight.position.set(120, 150, -90);
  sunLight.castShadow = !isSoftwareGl;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 420;
  const sd = 135;
  sunLight.shadow.camera.left = -sd;
  sunLight.shadow.camera.right = sd;
  sunLight.shadow.camera.top = sd;
  sunLight.shadow.camera.bottom = -sd;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.03;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const hemiLight = new THREE.HemisphereLight('#8ec5f0', '#4a4332', 0.92);
  scene.add(hemiLight);

  const fillLight = new THREE.DirectionalLight('#7ea8d8', 0.42);
  fillLight.position.set(-80, 60, 110);
  scene.add(fillLight);

  const state: AtmosphereState = {
    sunDir: new THREE.Vector3(),
    sunColor: new THREE.Color(),
    skyZenith: new THREE.Color(),
    skyHorizon: new THREE.Color(),
    fogColor: new THREE.Color(),
    fogDensity: 0.0014,
    cloudCoverage: 0.42,
    storminess: 0,
    nightFactor: 0,
  };

  const update = (
    timeOfDay: number,
    weather: WeatherMode,
    elapsed: number,
    windStrength: number,
    cameraPos: THREE.Vector3
  ): AtmosphereState => {
    mesh.position.copy(cameraPos);

    // Sun angle from 0..24h (12 = high noon, 18.2 = golden sunset, 0 = midnight)
    const angle = ((timeOfDay - 6) / 24) * Math.PI * 2;
    const sunY = Math.sin(angle);
    const sunX = Math.cos(angle) * 0.85;
    const sunZ = -0.52;
    state.sunDir.set(sunX, Math.max(sunY, -0.35), sunZ).normalize();

    const dayElev = Math.max(0, sunY);
    const night = Math.max(0, Math.min(1, (-sunY + 0.08) / 0.25));
    const golden = Math.max(0, 1 - Math.abs(sunY - 0.14) / 0.26) * (1 - night * 0.65);

    const isStorm = weather === 'storm';
    const isOvercast = weather === 'overcast';
    state.storminess = isStorm ? 0.92 : isOvercast ? 0.45 : 0;
    state.nightFactor = weather === 'night' ? 0.95 : night;
    state.cloudCoverage = isStorm ? 0.92 : isOvercast ? 0.78 : weather === 'sunset' ? 0.56 : 0.42;

    // Sky palette blending
    const dayZenith = new THREE.Color('#205b9e');
    const dayHorizon = new THREE.Color('#a7cce6');
    const goldZenith = new THREE.Color('#3b4e7c');
    const goldHorizon = new THREE.Color('#e8a26d');
    const nightZenith = new THREE.Color('#091122');
    const nightHorizon = new THREE.Color('#192842');
    const stormZenith = new THREE.Color('#252f3d');
    const stormHorizon = new THREE.Color('#4f5d6b');

    state.skyZenith.copy(dayZenith).lerp(goldZenith, golden).lerp(nightZenith, state.nightFactor);
    state.skyHorizon
      .copy(dayHorizon)
      .lerp(goldHorizon, golden)
      .lerp(nightHorizon, state.nightFactor);
    state.skyZenith.lerp(stormZenith, state.storminess * 0.85);
    state.skyHorizon.lerp(stormHorizon, state.storminess * 0.82);

    state.sunColor
      .set('#fff5dc')
      .lerp(new THREE.Color('#ffaa60'), golden)
      .lerp(new THREE.Color('#9ab8e8'), state.nightFactor);

    state.fogColor.copy(state.skyHorizon);
    state.fogDensity = isStorm ? 0.00145 : isOvercast ? 0.00095 : state.nightFactor > 0.6 ? 0.00105 : 0.00052;

    // Sync shader uniforms
    uniforms.uTime.value = elapsed;
    uniforms.uSunDir.value.copy(state.sunDir);
    uniforms.uZenithColor.value.copy(state.skyZenith);
    uniforms.uHorizonColor.value.copy(state.skyHorizon);
    uniforms.uSunColor.value.copy(state.sunColor);
    uniforms.uCloudCoverage.value = state.cloudCoverage;
    uniforms.uStorminess.value = state.storminess;
    uniforms.uWindSpeed.value = Math.max(0.25, windStrength);
    uniforms.uNightFactor.value = state.nightFactor;

    // Sync directional key light to follow player for crisp local shadow coverage
    const lightDir = state.sunDir.clone();
    if (lightDir.y < 0.25) lightDir.y = 0.25;
    lightDir.normalize();
    sunLight.position.copy(cameraPos).addScaledVector(lightDir, 150);
    sunLight.target.position.copy(cameraPos);
    sunLight.color.copy(state.sunColor);
    sunLight.intensity =
      (1.1 + dayElev * 1.45) * (1 - state.storminess * 0.55) * (1 - state.nightFactor * 0.68);
    hemiLight.color.copy(state.skyZenith).lerp(state.skyHorizon, 0.45);
    hemiLight.groundColor.set(state.nightFactor > 0.6 ? '#172030' : '#4a4332');
    hemiLight.intensity = 0.55 + (1 - state.nightFactor) * 0.48;

    return state;
  };

  return { mesh, sunLight, hemiLight, fillLight, update };
}
