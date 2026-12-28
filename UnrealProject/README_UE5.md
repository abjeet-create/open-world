# Solstice Coast — Unreal Engine 5.4+ C++ Project

This folder contains the **complete Unreal Engine 5 C++ project scaffold, World Partition streaming configuration, and procedural terrain generation system** for Solstice Coast.

> **Browser Preview Note**: Because this workspace runs in a web container without Unreal Engine 5 installed, the root web app (`src/`) remains an interactive real-time 3D browser preview mirroring these same terrain, splat-mapping, biome, road, water, cloud, and IK systems using Three.js.

## Project Architecture

```
UnrealProject/
├── SolsticeCoast.uproject
├── Config/
│   ├── DefaultEngine.ini        # World Partition grids, HLOD, Lumen, Nanite, VSM, async streaming
│   ├── DefaultGame.ini          # Project metadata & terrain manager defaults
│   └── DefaultScalability.ini   # Low / Medium / High / Epic scalability presets
└── Source/
    ├── SolsticeCoast.Target.cs
    ├── SolsticeCoastEditor.Target.cs
    └── SolsticeCoast/
        ├── SolsticeCoast.Build.cs
        ├── SolsticeCoast.h / .cpp
        ├── Public/World/
        │   ├── PerlinNoise.h            # Seeded 2D gradient Perlin, fBM, ridged, domain warp
        │   ├── BiomeTypes.h             # ESolsticeBiome, FSplatWeights, FProceduralTerrainSettings
        │   ├── TerrainSplatMapper.h     # Biome classifier, slope-based splat weights, Texture2D packer
        │   ├── ProceduralTerrainChunk.h # UProceduralMeshComponent chunk with LOD & collision
        │   └── ProceduralTerrainManager.h # World Partition-compatible runtime streaming manager
        └── Private/World/
            ├── PerlinNoise.cpp
            ├── TerrainSplatMapper.cpp
            ├── ProceduralTerrainChunk.cpp
            └── ProceduralTerrainManager.cpp
```

## Opening & Compiling in Unreal Engine 5.4+

1. Right-click `SolsticeCoast.uproject` → **Generate Visual Studio project files** (or Rider / Xcode on macOS).
2. Open `SolsticeCoast.sln` and compile the **`Development Editor`** configuration (`Win64` / `Mac` / `Linux`).
3. Launch the editor and create or open a **World Partition** level saved as `/Game/Maps/SolsticeCoast_OpenWorld`.
4. Place an **`AProceduralTerrainManager`** actor in the level and assign a material to **`TerrainMaterial`**.

## Terrain Splat Material Wiring (`M_SolsticeTerrain`)

The chunk generator automatically writes normalized weights into both **Vertex Colors** and the dynamic **`SplatWeightMap`** (`UTexture2D`, linear) parameter:
- **R** → Grass albedo / normal / roughness
- **G** → Rock cliff albedo / normal / roughness (driven by `1 - Normal.Z` slope between `RockSlopeStart` and `RockSlopeFull`)
- **B** → Sand / Beach / Desert albedo / normal / roughness
- **A** → Alpine Snow cap (elevation above `SnowLineMeters`, shed off steep slopes)

Inside `M_SolsticeTerrain`:
1. Add a **`TextureSampleParameter2D`** named **`SplatWeightMap`** (set Sampler Type to `Linear Color`).
2. Multiply each layer texture set (`Grass`, `Rock`, `Sand`, `Snow`) by its corresponding `R / G / B / A` channel (or use a `MaterialFunction` with triplanar projection on the `Rock` layer for steep cliffs).
3. Sum the weighted outputs and wire to Base Color, Roughness, and Normal.

## Next Systems Planned

- `ASplineRoadActor` & `ARailwayNetwork` conforming `USplineMeshComponent` ribbons to `SampleHeightMeters()`
- `UPoissonScatterComponent` spawning `UHierarchicalInstancedStaticMeshComponent` foliage driven by `ClassifyBiomeAt()`
- `UWaterBodyCustom` coastal ocean shader synchronized with `WaterLevelMeters`
- Chaos Vehicles & Control Rig 2-bone foot IK grounded against `SampleNormal()`
