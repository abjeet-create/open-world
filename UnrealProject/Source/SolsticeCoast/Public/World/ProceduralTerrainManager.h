#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "World/BiomeTypes.h"
#include "ProceduralTerrainManager.generated.h"

class UPerlinNoiseGenerator;
class AProceduralTerrainChunk;
class UMaterialInterface;
class UTexture2D;

/**
 * Master procedural open-world terrain controller designed for Unreal Engine 5
 * World Partition streaming.
 *
 * Responsibilities:
 * - Deterministic layered Perlin Noise heightmap evaluation (fBM + ridged peaks + coastal mask)
 * - Biome classification (Ocean, Beach, Plains, Forest, Desert, Mountain, Snow, City Plateau)
 * - Slope & elevation splat-map weight generation (Grass, Rock, Sand, Snow, Mud, Gravel)
 * - Seamless runtime chunk streaming with 2-tier LOD switching around the active player pawn
 * - Exportable heightmap & splat-map Texture2D utilities for Landscape import or material preview
 */
UCLASS(Config = Game, BlueprintType)
class SOLSTICECOAST_API AProceduralTerrainManager : public AActor
{
	GENERATED_BODY()

public:
	AProceduralTerrainManager();

	virtual void BeginPlay() override;
	virtual void Tick(float DeltaTime) override;

	/** Deterministic terrain height in meters at world (X, Y) meters. */
	UFUNCTION(BlueprintPure, Category = "Procedural|Terrain")
	float SampleHeightMeters(const FVector2D& WorldPosMeters) const;

	/** Unit-length finite-difference surface normal (UE Z-up). */
	UFUNCTION(BlueprintPure, Category = "Procedural|Terrain")
	FVector SampleNormal(const FVector2D& WorldPosMeters, float SampleStepMeters = 1.5f) const;

	/** Returns normalized [0, 1] moisture noise used for biome & mud splat blending. */
	UFUNCTION(BlueprintPure, Category = "Procedural|Terrain")
	float SampleMoisture01(const FVector2D& WorldPosMeters) const;

	/** Returns normalized [0, 1] micro-detail noise used to break up splat boundaries. */
	UFUNCTION(BlueprintPure, Category = "Procedural|Terrain")
	float SampleDetail01(const FVector2D& WorldPosMeters) const;

	/** Classifies the biome at world (X, Y) meters. */
	UFUNCTION(BlueprintPure, Category = "Procedural|Biome")
	ESolsticeBiome ClassifyBiomeAt(const FVector2D& WorldPosMeters) const;

	/** Returns normalized Grass/Rock/Sand/Snow/Mud/Gravel splat weights at world (X, Y). */
	UFUNCTION(BlueprintPure, Category = "Procedural|Splat")
	FSplatWeights SampleSplatWeightsAt(const FVector2D& WorldPosMeters) const;

	/** Forces a streaming update around the specified world location (cm). */
	UFUNCTION(BlueprintCallable, Category = "Procedural|Streaming")
	void UpdateStreamingAround(const FVector& FocusWorldLocationCm);

	/** Generates a standalone 2D grayscale heightmap Texture2D covering a square region in meters. */
	UFUNCTION(BlueprintCallable, Category = "Procedural|Export")
	UTexture2D* GenerateHeightmapTexture(
		const FVector2D& CenterMeters,
		float RegionSizeMeters,
		int32 Resolution = 256
	) const;

	/** Reinitializes noise generators and rebuilds all loaded chunks. */
	UFUNCTION(BlueprintCallable, Category = "Procedural|Terrain")
	void RegenerateWorld(int32 NewSeed);

	/** Returns count of currently streamed-in terrain chunks. */
	UFUNCTION(BlueprintPure, Category = "Procedural|Streaming")
	int32 GetLoadedChunkCount() const { return LoadedChunks.Num(); }

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Procedural|Settings")
	FProceduralTerrainSettings Settings;

	/** Material accepting Vertex Color (R=Grass, G=Rock, B=Sand, A=Snow) and/or SplatWeightMap texture param. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Procedural|Materials")
	TObjectPtr<UMaterialInterface> TerrainMaterial;

	/** Interval in seconds between chunk streaming updates around the active pawn. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Procedural|Streaming", meta = (ClampMin = "0.1"))
	float StreamingUpdateInterval = 0.5f;

protected:
	void EnsureNoiseInitialized();
	float ComputeContinentMask(const FVector2D& WorldPosMeters) const;
	void ApplyEngineeredPlateaus(const FVector2D& WorldPosMeters, float& InOutHeight) const;

	static FORCEINLINE float SmoothStep(float Edge0, float Edge1, float X)
	{
		const float T = FMath::Clamp((X - Edge0) / FMath::Max(KINDA_SMALL_NUMBER, Edge1 - Edge0), 0.0f, 1.0f);
		return T * T * (3.0f - 2.0f * T);
	}

private:
	UPROPERTY(Transient)
	TObjectPtr<UPerlinNoiseGenerator> ElevationNoise;

	UPROPERTY(Transient)
	TObjectPtr<UPerlinNoiseGenerator> DetailNoise;

	UPROPERTY(Transient)
	TMap<FIntPoint, TObjectPtr<AProceduralTerrainChunk>> LoadedChunks;

	float StreamTimer = 0.0f;
	FIntPoint LastCenterChunk = FIntPoint(INT32_MAX, INT32_MAX);
};
