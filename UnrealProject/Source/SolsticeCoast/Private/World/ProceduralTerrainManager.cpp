#include "World/ProceduralTerrainManager.h"
#include "Engine/World.h"
#include "Engine/Texture2D.h"
#include "Kismet/GameplayStatics.h"
#include "World/PerlinNoise.h"
#include "World/ProceduralTerrainChunk.h"
#include "World/TerrainSplatMapper.h"

AProceduralTerrainManager::AProceduralTerrainManager()
{
	PrimaryActorTick.bCanEverTick = true;
	PrimaryActorTick.TickInterval = 0.1f;

	ElevationNoise = CreateDefaultSubobject<UPerlinNoiseGenerator>(TEXT("ElevationNoise"));
	DetailNoise = CreateDefaultSubobject<UPerlinNoiseGenerator>(TEXT("DetailNoise"));
}

void AProceduralTerrainManager::EnsureNoiseInitialized()
{
	if (!ElevationNoise)
	{
		ElevationNoise = NewObject<UPerlinNoiseGenerator>(this);
	}
	if (!DetailNoise)
	{
		DetailNoise = NewObject<UPerlinNoiseGenerator>(this);
	}
	if (ElevationNoise->GetSeed() != Settings.Seed)
	{
		ElevationNoise->InitializeSeed(Settings.Seed);
		DetailNoise->InitializeSeed(Settings.Seed + 88421);
	}
}

void AProceduralTerrainManager::BeginPlay()
{
	Super::BeginPlay();
	EnsureNoiseInitialized();

	FVector FocusLoc = GetActorLocation();
	if (const APawn* PlayerPawn = UGameplayStatics::GetPlayerPawn(this, 0))
	{
		FocusLoc = PlayerPawn->GetActorLocation();
	}
	UpdateStreamingAround(FocusLoc);
}

void AProceduralTerrainManager::Tick(float DeltaTime)
{
	Super::Tick(DeltaTime);

	StreamTimer += DeltaTime;
	if (StreamTimer < StreamingUpdateInterval)
	{
		return;
	}
	StreamTimer = 0.0f;

	if (const APawn* PlayerPawn = UGameplayStatics::GetPlayerPawn(this, 0))
	{
		UpdateStreamingAround(PlayerPawn->GetActorLocation());
	}
}

float AProceduralTerrainManager::ComputeContinentMask(const FVector2D& WorldPosMeters) const
{
	const float Wx = WorldPosMeters.X + ElevationNoise->FBM2D(WorldPosMeters.X * 0.0028f, WorldPosMeters.Y * 0.0028f, 3) * 85.0f;
	const float Wy = WorldPosMeters.Y + DetailNoise->FBM2D(WorldPosMeters.X * 0.0028f + 11.4f, WorldPosMeters.Y * 0.0028f - 7.1f, 3) * 85.0f;

	const float Rx = (Wx - 70.0f) / 480.0f;
	const float Ry = (Wy + 85.0f) / 420.0f;
	float Mask = 1.0f - SmoothStep(0.68f, 1.18f, FMath::Sqrt(Rx * Rx + Ry * Ry));

	// Carve scenic bay south-west of downtown
	const float BayDx = (WorldPosMeters.X + 125.0f) / 145.0f;
	const float BayDy = (WorldPosMeters.Y - 210.0f) / 130.0f;
	const float Bay = 1.0f - SmoothStep(0.45f, 1.05f, FMath::Sqrt(BayDx * BayDx + BayDy * BayDy));
	Mask -= Bay * 0.92f;

	return FMath::Clamp(Mask, 0.0f, 1.0f);
}

void AProceduralTerrainManager::ApplyEngineeredPlateaus(const FVector2D& WorldPosMeters, float& InOutHeight) const
{
	// Flatten Downtown Metropolis plateau
	const float CityDx = FMath::Max(0.0f, FMath::Abs(WorldPosMeters.X) - 108.0f);
	const float CityDy = FMath::Max(0.0f, FMath::Abs(WorldPosMeters.Y + 45.0f) - 96.0f);
	const float CityDist = FMath::Sqrt(CityDx * CityDx + CityDy * CityDy);
	if (CityDist < 58.0f)
	{
		const float W = 1.0f - SmoothStep(0.0f, 58.0f, CityDist);
		InOutHeight = FMath::Lerp(InOutHeight, 4.5f, W);
		return;
	}

	// Flatten Mesa Airfield runway plateau
	const float AirDx = FMath::Max(0.0f, FMath::Abs(WorldPosMeters.X - 270.0f) - 92.0f);
	const float AirDy = FMath::Max(0.0f, FMath::Abs(WorldPosMeters.Y - 65.0f) - 34.0f);
	const float AirDist = FMath::Sqrt(AirDx * AirDx + AirDy * AirDy);
	if (AirDist < 48.0f)
	{
		const float W = 1.0f - SmoothStep(0.0f, 48.0f, AirDist);
		InOutHeight = FMath::Lerp(InOutHeight, 9.5f, W);
	}
}

float AProceduralTerrainManager::SampleHeightMeters(const FVector2D& WorldPosMeters) const
{
	if (!ElevationNoise || !DetailNoise)
	{
		return 0.0f;
	}

	const float Mask = ComputeContinentMask(WorldPosMeters);
	const float BaseHills = ElevationNoise->FBM2D(
		WorldPosMeters.X * Settings.BaseFrequency,
		WorldPosMeters.Y * Settings.BaseFrequency,
		Settings.Octaves,
		Settings.Lacunarity,
		Settings.Persistence
	) * Settings.HeightAmplitudeMeters;

	const float Micro = DetailNoise->FBM2D(
		WorldPosMeters.X * 0.018f,
		WorldPosMeters.Y * 0.018f,
		3
	) * 2.1f;

	// Ridged alpine massif in the north-northwest
	const float MountainMask = SmoothStep(-135.0f, -310.0f, WorldPosMeters.Y) *
		SmoothStep(230.0f, -30.0f, WorldPosMeters.X) * Mask;
	const float Ridges = ElevationNoise->Ridged2D(
		WorldPosMeters.X * 0.0045f + 3.2f,
		WorldPosMeters.Y * 0.0045f - 1.9f,
		4
	);
	const float PeakBoost = MountainMask * (20.0f + Ridges * Settings.MountainPeakMeters);

	const float SeaDepth = (1.0f - Mask) * -18.0f;
	float Height = SeaDepth + Mask * (6.2f + BaseHills * 0.55f + Micro) + PeakBoost;

	ApplyEngineeredPlateaus(WorldPosMeters, Height);
	return Height;
}

FVector AProceduralTerrainManager::SampleNormal(const FVector2D& WorldPosMeters, float SampleStepMeters) const
{
	const float HL = SampleHeightMeters(WorldPosMeters + FVector2D(-SampleStepMeters, 0.0f));
	const float HR = SampleHeightMeters(WorldPosMeters + FVector2D( SampleStepMeters, 0.0f));
	const float HD = SampleHeightMeters(WorldPosMeters + FVector2D(0.0f, -SampleStepMeters));
	const float HU = SampleHeightMeters(WorldPosMeters + FVector2D(0.0f,  SampleStepMeters));

	FVector Normal(HL - HR, HD - HU, 2.0f * SampleStepMeters);
	Normal.Normalize();
	return Normal;
}

float AProceduralTerrainManager::SampleMoisture01(const FVector2D& WorldPosMeters) const
{
	if (!ElevationNoise)
	{
		return 0.5f;
	}
	return FMath::Clamp(ElevationNoise->FBM2D(WorldPosMeters.X * 0.004f - 22.7f, WorldPosMeters.Y * 0.004f + 14.3f, 3) * 0.5f + 0.5f, 0.0f, 1.0f);
}

float AProceduralTerrainManager::SampleDetail01(const FVector2D& WorldPosMeters) const
{
	if (!DetailNoise)
	{
		return 0.5f;
	}
	return FMath::Clamp(DetailNoise->FBM2D(WorldPosMeters.X * 0.06f, WorldPosMeters.Y * 0.06f, 2) * 0.5f + 0.5f, 0.0f, 1.0f);
}

ESolsticeBiome AProceduralTerrainManager::ClassifyBiomeAt(const FVector2D& WorldPosMeters) const
{
	const float Height = SampleHeightMeters(WorldPosMeters);
	const float Slope = 1.0f - FMath::Clamp(SampleNormal(WorldPosMeters).Z, 0.0f, 1.0f);
	const float Moisture = SampleMoisture01(WorldPosMeters);
	const float Temperature = FMath::Clamp(SmoothStep(-240.0f, 240.0f, WorldPosMeters.X * 0.65f + WorldPosMeters.Y * 0.35f), 0.0f, 1.0f);
	const bool bInCity = (FMath::Abs(WorldPosMeters.X) < 126.0f && WorldPosMeters.Y > -152.0f && WorldPosMeters.Y < 60.0f);

	return UTerrainSplatMapper::ClassifyBiome(Height, Slope, Moisture, Temperature, Settings, bInCity);
}

FSplatWeights AProceduralTerrainManager::SampleSplatWeightsAt(const FVector2D& WorldPosMeters) const
{
	const float Height = SampleHeightMeters(WorldPosMeters);
	const FVector Normal = SampleNormal(WorldPosMeters);
	const float Moisture = SampleMoisture01(WorldPosMeters);
	const float Detail = SampleDetail01(WorldPosMeters);
	const ESolsticeBiome Biome = ClassifyBiomeAt(WorldPosMeters);
	return UTerrainSplatMapper::ComputeSplatWeights(Height, Normal, Moisture, Detail, Biome, Settings);
}

void AProceduralTerrainManager::UpdateStreamingAround(const FVector& FocusWorldLocationCm)
{
	UWorld* World = GetWorld();
	if (!World)
	{
		return;
	}

	EnsureNoiseInitialized();

	const float ChunkSizeCm = Settings.ChunkSizeMeters * 100.0f;
	const FIntPoint CenterChunk(
		FMath::FloorToInt((FocusWorldLocationCm.X + ChunkSizeCm * 0.5f) / ChunkSizeCm),
		FMath::FloorToInt((FocusWorldLocationCm.Y + ChunkSizeCm * 0.5f) / ChunkSizeCm)
	);

	if (CenterChunk == LastCenterChunk && LoadedChunks.Num() > 0)
	{
		return;
	}
	LastCenterChunk = CenterChunk;

	const int32 Radius = FMath::Clamp(Settings.StreamRadiusChunks, 1, 8);
	TSet<FIntPoint> Wanted;

	for (int32 dy = -Radius; dy <= Radius; ++dy)
	{
		for (int32 dx = -Radius; dx <= Radius; ++dx)
		{
			const float Dist = FMath::Sqrt(static_cast<float>(dx * dx + dy * dy));
			if (Dist > static_cast<float>(Radius) + 0.55f)
			{
				continue;
			}

			const FIntPoint Coord(CenterChunk.X + dx, CenterChunk.Y + dy);
			Wanted.Add(Coord);

			const int32 DesiredLOD = (Dist <= 1.75f) ? 0 : (Dist <= 3.1f ? 1 : 2);
			TObjectPtr<AProceduralTerrainChunk>* Existing = LoadedChunks.Find(Coord);

			if (!Existing)
			{
				FActorSpawnParameters SpawnParams;
				SpawnParams.Owner = this;
				SpawnParams.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;

				if (AProceduralTerrainChunk* Chunk = World->SpawnActor<AProceduralTerrainChunk>(AProceduralTerrainChunk::StaticClass(), SpawnParams))
				{
					Chunk->BuildChunk(this, Coord, DesiredLOD, Settings, TerrainMaterial);
					LoadedChunks.Add(Coord, Chunk);
				}
			}
			else if ((*Existing)->GetLODLevel() != DesiredLOD && Dist < 1.5f)
			{
				(*Existing)->BuildChunk(this, Coord, DesiredLOD, Settings, TerrainMaterial);
			}
		}
	}

	// Unload out-of-range chunks cleanly
	TArray<FIntPoint> ToRemove;
	for (const auto& Pair : LoadedChunks)
	{
		if (!Wanted.Contains(Pair.Key))
		{
			ToRemove.Add(Pair.Key);
		}
	}
	for (const FIntPoint& Coord : ToRemove)
	{
		if (AProceduralTerrainChunk* Chunk = LoadedChunks[Coord])
		{
			Chunk->Destroy();
		}
		LoadedChunks.Remove(Coord);
	}
}

UTexture2D* AProceduralTerrainManager::GenerateHeightmapTexture(
	const FVector2D& CenterMeters,
	float RegionSizeMeters,
	int32 Resolution) const
{
	const int32 Res = FMath::Clamp(Resolution, 16, 1024);
	UTexture2D* Tex = UTexture2D::CreateTransient(Res, Res, PF_B8G8R8A8);
	if (!Tex)
	{
		return nullptr;
	}

	Tex->SRGB = false;
	Tex->AddressX = TA_Clamp;
	Tex->AddressY = TA_Clamp;

	FTexture2DMipMap& Mip = Tex->GetPlatformData()->Mips[0];
	FColor* Pixels = static_cast<FColor*>(Mip.BulkData.Lock(LOCK_READ_WRITE));

	const float Half = RegionSizeMeters * 0.5f;
	const float MinH = -20.0f;
	const float MaxH = Settings.MountainPeakMeters + 35.0f;

	for (int32 iy = 0; iy < Res; ++iy)
	{
		const float Wy = CenterMeters.Y - Half + (static_cast<float>(iy) / (Res - 1)) * RegionSizeMeters;
		for (int32 ix = 0; ix < Res; ++ix)
		{
			const float Wx = CenterMeters.X - Half + (static_cast<float>(ix) / (Res - 1)) * RegionSizeMeters;
			const float H = SampleHeightMeters(FVector2D(Wx, Wy));
			const uint8 Enc = static_cast<uint8>(FMath::Clamp(FMath::RoundToInt(((H - MinH) / (MaxH - MinH)) * 255.0f), 0, 255));
			Pixels[iy * Res + ix] = FColor(Enc, Enc, Enc, 255);
		}
	}

	Mip.BulkData.Unlock();
	Tex->UpdateResource();
	return Tex;
}

void AProceduralTerrainManager::RegenerateWorld(int32 NewSeed)
{
	Settings.Seed = NewSeed;
	EnsureNoiseInitialized();

	for (const auto& Pair : LoadedChunks)
	{
		if (AProceduralTerrainChunk* Chunk = Pair.Value)
		{
			Chunk->Destroy();
		}
	}
	LoadedChunks.Empty();
	LastCenterChunk = FIntPoint(INT32_MAX, INT32_MAX);

	FVector FocusLoc = GetActorLocation();
	if (const APawn* PlayerPawn = UGameplayStatics::GetPlayerPawn(this, 0))
	{
		FocusLoc = PlayerPawn->GetActorLocation();
	}
	UpdateStreamingAround(FocusLoc);
}
