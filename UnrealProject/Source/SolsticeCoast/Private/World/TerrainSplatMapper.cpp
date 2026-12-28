#include "World/TerrainSplatMapper.h"
#include "Engine/Texture2D.h"

ESolsticeBiome UTerrainSplatMapper::ClassifyBiome(
	float HeightMeters,
	float Slope,
	float Moisture01,
	float Temperature01,
	const FProceduralTerrainSettings& Settings,
	bool bInsideCityPlateau)
{
	if (HeightMeters < Settings.WaterLevelMeters - 0.15f)
	{
		return ESolsticeBiome::Ocean;
	}
	if (bInsideCityPlateau && Slope < 0.25f)
	{
		return ESolsticeBiome::CityPlateau;
	}
	if (HeightMeters < Settings.WaterLevelMeters + Settings.SandLineMeters && Temperature01 > 0.28f)
	{
		return ESolsticeBiome::Beach;
	}
	if (HeightMeters >= Settings.SnowLineMeters || (HeightMeters >= Settings.SnowLineMeters - 10.0f && Temperature01 < 0.30f))
	{
		return ESolsticeBiome::Snow;
	}
	if (HeightMeters > 34.0f || Slope > Settings.RockSlopeFull * 0.85f)
	{
		return ESolsticeBiome::Mountain;
	}
	if (Temperature01 > 0.68f && Moisture01 < 0.36f)
	{
		return ESolsticeBiome::Desert;
	}
	if (Moisture01 > 0.54f)
	{
		return ESolsticeBiome::Forest;
	}
	return ESolsticeBiome::Plains;
}

FSplatWeights UTerrainSplatMapper::ComputeSplatWeights(
	float HeightMeters,
	const FVector& WorldNormal,
	float Moisture01,
	float DetailNoise01,
	ESolsticeBiome Biome,
	const FProceduralTerrainSettings& Settings)
{
	FSplatWeights W;

	// Unreal Z-up: Slope = 0 on flat ground, 1 on vertical cliff
	const float Slope = 1.0f - FMath::Clamp(WorldNormal.Z, 0.0f, 1.0f);
	const float NoiseJitter = (DetailNoise01 - 0.5f) * 0.08f;

	// 1. Base Grass weight (dominant on gentle lowlands & plains)
	W.Grass = (Biome == ESolsticeBiome::Desert || Biome == ESolsticeBiome::Ocean) ? 0.08f : 1.0f;

	// 2. Sand & shoreline wet Mud transition
	const float SandMask = 1.0f - SmoothStep(
		Settings.WaterLevelMeters + Settings.SandLineMeters * 0.45f,
		Settings.WaterLevelMeters + Settings.SandLineMeters + 1.8f + DetailNoise01 * 1.4f,
		HeightMeters
	);
	const float DesertSandBoost = (Biome == ESolsticeBiome::Desert) ? 0.92f : 0.0f;
	const float EffectiveSand = FMath::Clamp(FMath::Max(SandMask, DesertSandBoost), 0.0f, 1.0f);
	W.Sand = EffectiveSand;
	W.Grass *= (1.0f - EffectiveSand);

	const float WetShore = 1.0f - SmoothStep(Settings.WaterLevelMeters - 0.8f, Settings.WaterLevelMeters + 1.2f, HeightMeters);
	W.Mud = WetShore * (0.45f + Moisture01 * 0.35f);

	// 3. Gravel foothills transition between grass and alpine rock
	const float GravelBand = SmoothStep(18.0f, 32.0f, HeightMeters + DetailNoise01 * 6.0f) *
		(1.0f - SmoothStep(44.0f, 56.0f, HeightMeters));
	W.Gravel = GravelBand * 0.55f;

	// 4. Slope-driven Rock cliff blending (overrides grass/sand on steep faces)
	const float RockMask = SmoothStep(Settings.RockSlopeStart, Settings.RockSlopeFull, Slope + NoiseJitter);
	W.Rock = RockMask * 1.35f;
	W.Grass *= (1.0f - RockMask);
	W.Sand *= (1.0f - RockMask * 0.72f);

	// 5. Elevation-driven Alpine Snow cap (sheds off steep cliff walls)
	const float SnowMask = SmoothStep(
		Settings.SnowLineMeters - 6.0f,
		Settings.SnowLineMeters + 8.0f,
		HeightMeters + NoiseJitter * 18.0f
	) * (1.0f - SmoothStep(0.36f, 0.58f, Slope));
	W.Snow = SnowMask;
	W.Grass *= (1.0f - SnowMask);
	W.Rock *= (1.0f - SnowMask * 0.55f);

	W.Normalize();
	return W;
}

UTexture2D* UTerrainSplatMapper::CreateSplatTextureFromWeights(
	const TArray<FSplatWeights>& Weights,
	int32 Width,
	int32 Height,
	UObject* Outer)
{
	if (Width <= 0 || Height <= 0 || Weights.Num() < Width * Height)
	{
		return nullptr;
	}

	UTexture2D* SplatTex = UTexture2D::CreateTransient(Width, Height, PF_B8G8R8A8);
	if (!SplatTex)
	{
		return nullptr;
	}

	SplatTex->SRGB = false; // Linear data texture for accurate shader weight blending
	SplatTex->AddressX = TA_Clamp;
	SplatTex->AddressY = TA_Clamp;
	SplatTex->Filter = TF_Bilinear;

	FTexture2DMipMap& Mip = SplatTex->GetPlatformData()->Mips[0];
	void* Data = Mip.BulkData.Lock(LOCK_READ_WRITE);
	FColor* Pixels = static_cast<FColor*>(Data);

	const int32 Total = Width * Height;
	for (int32 i = 0; i < Total; ++i)
	{
		Pixels[i] = Weights[i].ToPrimarySplatColor();
	}

	Mip.BulkData.Unlock();
	SplatTex->UpdateResource();
	return SplatTex;
}
