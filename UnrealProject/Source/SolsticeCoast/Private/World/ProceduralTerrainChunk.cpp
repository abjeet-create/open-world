#include "World/ProceduralTerrainChunk.h"
#include "ProceduralMeshComponent.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "World/ProceduralTerrainManager.h"
#include "World/TerrainSplatMapper.h"

AProceduralTerrainChunk::AProceduralTerrainChunk()
{
	PrimaryActorTick.bCanEverTick = false;

	MeshComponent = CreateDefaultSubobject<UProceduralMeshComponent>(TEXT("TerrainMesh"));
	MeshComponent->bUseAsyncCooking = true;
	MeshComponent->SetCastShadow(true);
	MeshComponent->SetCollisionProfileName(TEXT("BlockAll"));
	SetRootComponent(MeshComponent);
}

void AProceduralTerrainChunk::BuildChunk(
	AProceduralTerrainManager* Manager,
	const FIntPoint& InChunkCoord,
	int32 InLODLevel,
	const FProceduralTerrainSettings& Settings,
	UMaterialInterface* BaseTerrainMaterial)
{
	if (!Manager)
	{
		return;
	}

	ChunkCoord = InChunkCoord;
	LODLevel = FMath::Clamp(InLODLevel, 0, 2);

	// Scale vertex resolution down cleanly on distant LOD tiers
	const int32 StepDiv = (LODLevel == 0) ? 1 : (LODLevel == 1 ? 2 : 4);
	const int32 Side = FMath::Max(9, ((Settings.VerticesPerSide - 1) / StepDiv) + 1);
	const float ChunkSizeCm = Settings.ChunkSizeMeters * 100.0f;
	const float StepCm = ChunkSizeCm / static_cast<float>(Side - 1);
	const float OriginX = ChunkCoord.X * ChunkSizeCm - ChunkSizeCm * 0.5f;
	const float OriginY = ChunkCoord.Y * ChunkSizeCm - ChunkSizeCm * 0.5f;

	SetActorLocation(FVector(OriginX, OriginY, 0.0f));

	const int32 VertexCount = Side * Side;
	const int32 QuadCount = (Side - 1) * (Side - 1);

	TArray<FVector> Vertices;
	TArray<FVector> Normals;
	TArray<FVector2D> UVs;
	TArray<FColor> VertexColors;
	TArray<FProcMeshTangent> Tangents;
	TArray<int32> Triangles;
	TArray<FSplatWeights> SplatWeights;

	Vertices.SetNumUninitialized(VertexCount);
	Normals.SetNumUninitialized(VertexCount);
	UVs.SetNumUninitialized(VertexCount);
	VertexColors.SetNumUninitialized(VertexCount);
	Tangents.SetNumUninitialized(VertexCount);
	SplatWeights.SetNumUninitialized(VertexCount);
	Heightmap.SetNumUninitialized(VertexCount);
	Triangles.Reserve(QuadCount * 6);

	for (int32 iy = 0; iy < Side; ++iy)
	{
		const float LocalY = iy * StepCm;
		const float WorldYm = (OriginY + LocalY) * 0.01f;

		for (int32 ix = 0; ix < Side; ++ix)
		{
			const float LocalX = ix * StepCm;
			const float WorldXm = (OriginX + LocalX) * 0.01f;
			const FVector2D WorldPosM(WorldXm, WorldYm);

			const float HeightM = Manager->SampleHeightMeters(WorldPosM);
			const FVector Normal = Manager->SampleNormal(WorldPosM);
			const float Moisture = Manager->SampleMoisture01(WorldPosM);
			const float Detail = Manager->SampleDetail01(WorldPosM);
			const ESolsticeBiome Biome = Manager->ClassifyBiomeAt(WorldPosM);

			const FSplatWeights Weights = UTerrainSplatMapper::ComputeSplatWeights(
				HeightM,
				Normal,
				Moisture,
				Detail,
				Biome,
				Settings
			);

			const int32 Idx = iy * Side + ix;
			Heightmap[Idx] = HeightM;
			Vertices[Idx] = FVector(LocalX, LocalY, HeightM * 100.0f);
			Normals[Idx] = Normal;
			UVs[Idx] = FVector2D(
				static_cast<float>(ix) / static_cast<float>(Side - 1),
				static_cast<float>(iy) / static_cast<float>(Side - 1)
			);
			VertexColors[Idx] = Weights.ToPrimarySplatColor();
			SplatWeights[Idx] = Weights;

			// Orthogonal tangent along +X for clean normal-map shading
			FVector TangentVec = FVector::CrossProduct(Normal, FVector(0.0f, 1.0f, 0.0f));
			if (!TangentVec.Normalize())
			{
				TangentVec = FVector(1.0f, 0.0f, 0.0f);
			}
			Tangents[Idx] = FProcMeshTangent(TangentVec, false);
		}
	}

	// Counter-clockwise UE winding (upward +Z normals)
	for (int32 iy = 0; iy < Side - 1; ++iy)
	{
		for (int32 ix = 0; ix < Side - 1; ++ix)
		{
			const int32 BottomLeft  = iy * Side + ix;
			const int32 BottomRight = BottomLeft + 1;
			const int32 TopLeft     = BottomLeft + Side;
			const int32 TopRight    = TopLeft + 1;

			Triangles.Add(BottomLeft);
			Triangles.Add(TopLeft);
			Triangles.Add(BottomRight);

			Triangles.Add(BottomRight);
			Triangles.Add(TopLeft);
			Triangles.Add(TopRight);
		}
	}

	const bool bEnableCollision = (LODLevel == 0);
	MeshComponent->ClearAllMeshSections();
	MeshComponent->CreateMeshSection(
		0,
		Vertices,
		Triangles,
		Normals,
		UVs,
		VertexColors,
		Tangents,
		bEnableCollision
	);

	// Generate linear RGBA splat weightmap texture (R=Grass, G=Rock, B=Sand, A=Snow)
	SplatMapTexture = UTerrainSplatMapper::CreateSplatTextureFromWeights(SplatWeights, Side, Side, this);

	if (BaseTerrainMaterial)
	{
		DynamicMaterial = UMaterialInstanceDynamic::Create(BaseTerrainMaterial, this);
		if (DynamicMaterial && SplatMapTexture)
		{
			DynamicMaterial->SetTextureParameterValue(TEXT("SplatWeightMap"), SplatMapTexture);
			DynamicMaterial->SetScalarParameterValue(TEXT("ChunkSizeMeters"), Settings.ChunkSizeMeters);
			MeshComponent->SetMaterial(0, DynamicMaterial);
		}
	}
}
