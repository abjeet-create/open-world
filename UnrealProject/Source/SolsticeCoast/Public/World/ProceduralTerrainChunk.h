#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "World/BiomeTypes.h"
#include "ProceduralTerrainChunk.generated.h"

class UProceduralMeshComponent;
class UMaterialInterface;
class UMaterialInstanceDynamic;
class UTexture2D;
class AProceduralTerrainManager;

/**
 * Single streamed terrain chunk backed by UProceduralMeshComponent.
 * Generates heightmap vertices, analytical finite-difference normals, UV coordinates,
 * slope-based splat-map vertex colors (R=Grass, G=Rock, B=Sand, A=Snow),
 * linear RGBA splat weightmap texture, and physics collision.
 */
UCLASS(BlueprintType)
class SOLSTICECOAST_API AProceduralTerrainChunk : public AActor
{
	GENERATED_BODY()

public:
	AProceduralTerrainChunk();

	/**
	 * Builds (or rebuilds) the chunk mesh at the given grid coordinates and LOD tier.
	 * LOD 0 = full VerticesPerSide resolution + collision; LOD 1+ = half resolution for distant horizon.
	 */
	UFUNCTION(BlueprintCallable, Category = "Procedural|Terrain")
	void BuildChunk(
		AProceduralTerrainManager* Manager,
		const FIntPoint& InChunkCoord,
		int32 InLODLevel,
		const FProceduralTerrainSettings& Settings,
		UMaterialInterface* BaseTerrainMaterial
	);

	/** Returns the world grid coordinate of this chunk. */
	UFUNCTION(BlueprintPure, Category = "Procedural|Terrain")
	FIntPoint GetChunkCoord() const { return ChunkCoord; }

	/** Returns the active LOD level (0 = highest detail). */
	UFUNCTION(BlueprintPure, Category = "Procedural|Terrain")
	int32 GetLODLevel() const { return LODLevel; }

	/** Returns the generated heightmap samples (row-major, meters) for downstream foliage/road placement. */
	const TArray<float>& GetHeightmap() const { return Heightmap; }

	/** Returns the generated splat texture bound to the chunk's Dynamic Material Instance. */
	UFUNCTION(BlueprintPure, Category = "Procedural|Terrain")
	UTexture2D* GetSplatMapTexture() const { return SplatMapTexture; }

protected:
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Procedural|Terrain")
	TObjectPtr<UProceduralMeshComponent> MeshComponent;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> DynamicMaterial;

	UPROPERTY(Transient)
	TObjectPtr<UTexture2D> SplatMapTexture;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Procedural|Terrain")
	FIntPoint ChunkCoord = FIntPoint::ZeroValue;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Procedural|Terrain")
	int32 LODLevel = 0;

private:
	TArray<float> Heightmap;
};
