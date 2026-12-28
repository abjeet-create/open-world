#pragma once

#include "CoreMinimal.h"
#include "BiomeTypes.generated.h"

UENUM(BlueprintType)
enum class ESolsticeBiome : uint8
{
	Ocean		UMETA(DisplayName = "Ocean"),
	Beach		UMETA(DisplayName = "Beach"),
	Plains		UMETA(DisplayName = "Plains"),
	Forest		UMETA(DisplayName = "Forest"),
	Desert		UMETA(DisplayName = "Desert"),
	Mountain	UMETA(DisplayName = "Mountain"),
	Snow		UMETA(DisplayName = "Alpine Snow"),
	CityPlateau	UMETA(DisplayName = "City Plateau")
};

/**
 * Normalized terrain layer splat weights for procedural material blending.
 * Primary channels map directly to RGBA vertex colors or splat weightmap textures:
 * R = Grass, G = Rock, B = Sand, A = Snow (with Mud/Gravel stored in secondary texture).
 */
USTRUCT(BlueprintType)
struct SOLSTICECOAST_API FSplatWeights
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Terrain|Splat")
	float Grass = 0.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Terrain|Splat")
	float Rock = 0.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Terrain|Splat")
	float Sand = 0.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Terrain|Splat")
	float Snow = 0.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Terrain|Splat")
	float Mud = 0.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Terrain|Splat")
	float Gravel = 0.0f;

	/** Ensures all weights are non-negative and sum strictly to 1.0. */
	void Normalize()
	{
		Grass  = FMath::Max(0.0f, Grass);
		Rock   = FMath::Max(0.0f, Rock);
		Sand   = FMath::Max(0.0f, Sand);
		Snow   = FMath::Max(0.0f, Snow);
		Mud    = FMath::Max(0.0f, Mud);
		Gravel = FMath::Max(0.0f, Gravel);

		const float Total = Grass + Rock + Sand + Snow + Mud + Gravel;
		if (Total > KINDA_SMALL_NUMBER)
		{
			const float Inv = 1.0f / Total;
			Grass  *= Inv;
			Rock   *= Inv;
			Sand   *= Inv;
			Snow   *= Inv;
			Mud    *= Inv;
			Gravel *= Inv;
		}
		else
		{
			Grass = 1.0f;
		}
	}

	/** Packs primary Grass (R), Rock (G), Sand (B), Snow (A) weights into FColor for Vertex Color or Texture2D export. */
	FColor ToPrimarySplatColor() const
	{
		return FColor(
			static_cast<uint8>(FMath::Clamp(FMath::RoundToInt(Grass * 255.0f), 0, 255)),
			static_cast<uint8>(FMath::Clamp(FMath::RoundToInt(Rock * 255.0f), 0, 255)),
			static_cast<uint8>(FMath::Clamp(FMath::RoundToInt(Sand * 255.0f), 0, 255)),
			static_cast<uint8>(FMath::Clamp(FMath::RoundToInt(Snow * 255.0f), 0, 255))
		);
	}
};

/**
 * Editable procedural terrain generation parameters matching Unreal Engine 5 World Partition scale.
 */
USTRUCT(BlueprintType)
struct SOLSTICECOAST_API FProceduralTerrainSettings
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Procedural|Noise")
	int32 Seed = 202607;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Procedural|Noise", meta = (ClampMin = "1", ClampMax = "8"))
	int32 Octaves = 5;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Procedural|Noise")
	float BaseFrequency = 0.0042f; // cycles per meter

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Procedural|Noise")
	float Lacunarity = 2.02f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Procedural|Noise")
	float Persistence = 0.5f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Procedural|Height")
	float HeightAmplitudeMeters = 28.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Procedural|Height")
	float MountainPeakMeters = 88.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Procedural|Height")
	float WaterLevelMeters = 0.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Procedural|Height")
	float SandLineMeters = 3.6f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Procedural|Height")
	float SnowLineMeters = 54.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Procedural|Splat", meta = (ClampMin = "0.05", ClampMax = "0.85"))
	float RockSlopeStart = 0.22f; // 1 - Normal.Z

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Procedural|Splat", meta = (ClampMin = "0.10", ClampMax = "0.95"))
	float RockSlopeFull = 0.44f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Procedural|Streaming")
	float ChunkSizeMeters = 96.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Procedural|Streaming", meta = (ClampMin = "9", ClampMax = "257"))
	int32 VerticesPerSide = 65;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Procedural|Streaming", meta = (ClampMin = "1", ClampMax = "8"))
	int32 StreamRadiusChunks = 4;
};
