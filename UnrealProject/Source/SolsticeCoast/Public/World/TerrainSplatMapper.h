#pragma once

#include "CoreMinimal.h"
#include "World/BiomeTypes.h"
#include "TerrainSplatMapper.generated.h"

/**
 * Pure biome classification and slope/elevation-based splat-map weight blending utility.
 * Supports Grass, Rock, Sand, Snow, Mud, and Gravel textures seamlessly in C++ and Blueprints.
 */
UCLASS(BlueprintType)
class SOLSTICECOAST_API UTerrainSplatMapper : public UObject
{
	GENERATED_BODY()

public:
	/**
	 * Classifies the dominant biome at a world coordinate using elevation, slope,
	 * moisture noise, and temperature noise.
	 */
	UFUNCTION(BlueprintPure, Category = "Procedural|Biome")
	static ESolsticeBiome ClassifyBiome(
		float HeightMeters,
		float Slope,
		float Moisture01,
		float Temperature01,
		const FProceduralTerrainSettings& Settings,
		bool bInsideCityPlateau = false
	);

	/**
	 * Computes smooth normalized splat weights (Grass, Rock, Sand, Snow, Mud, Gravel)
	 * from world elevation, surface slope (0 = flat, 1 = vertical), moisture, and biome.
	 */
	UFUNCTION(BlueprintPure, Category = "Procedural|Splat")
	static FSplatWeights ComputeSplatWeights(
		float HeightMeters,
		const FVector& WorldNormal,
		float Moisture01,
		float DetailNoise01,
		ESolsticeBiome Biome,
		const FProceduralTerrainSettings& Settings
	);

	/**
	 * Generates a transient RGBA8 UTexture2D splat map (R=Grass, G=Rock, B=Sand, A=Snow)
	 * for binding directly into a UE5 Landscape or ProceduralMesh MaterialInstanceDynamic.
	 */
	UFUNCTION(BlueprintCallable, Category = "Procedural|Splat")
	static UTexture2D* CreateSplatTextureFromWeights(
		const TArray<FSplatWeights>& Weights,
		int32 Width,
		int32 Height,
		UObject* Outer = nullptr
	);

private:
	static FORCEINLINE float SmoothStep(float Edge0, float Edge1, float X)
	{
		const float T = FMath::Clamp((X - Edge0) / FMath::Max(KINDA_SMALL_NUMBER, Edge1 - Edge0), 0.0f, 1.0f);
		return T * T * (3.0f - 2.0f * T);
	}
};
