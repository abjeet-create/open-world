#pragma once

#include "CoreMinimal.h"
#include "PerlinNoise.generated.h"

/**
 * Deterministic seeded 2D Gradient Perlin Noise generator supporting:
 * - Single-octave smooth gradient noise [-1, 1]
 * - Layered fractal Brownian motion (fBM)
 * - Ridged multifractal noise for alpine mountain spines
 * - Domain warping for organic coastlines, valleys, and desert dunes
 */
UCLASS(BlueprintType)
class SOLSTICECOAST_API UPerlinNoiseGenerator : public UObject
{
	GENERATED_BODY()

public:
	UPerlinNoiseGenerator();

	/** Initializes the 512-entry permutation table from a deterministic seed. */
	UFUNCTION(BlueprintCallable, Category = "Procedural|Noise")
	void InitializeSeed(int32 InSeed);

	/** Classic 2D gradient Perlin noise returning values in approximately [-1, 1]. */
	UFUNCTION(BlueprintPure, Category = "Procedural|Noise")
	float Noise2D(float X, float Y) const;

	/** Layered fractal Brownian motion (fBM) normalized to approximately [-1, 1]. */
	UFUNCTION(BlueprintPure, Category = "Procedural|Noise")
	float FBM2D(float X, float Y, int32 Octaves = 5, float Lacunarity = 2.02f, float Gain = 0.5f) const;

	/** Ridged multifractal noise returning values in [0, 1], ideal for sharp peaks and valleys. */
	UFUNCTION(BlueprintPure, Category = "Procedural|Noise")
	float Ridged2D(float X, float Y, int32 Octaves = 4, float Lacunarity = 2.08f, float Gain = 0.5f) const;

	/** Domain-warped fBM that bends coordinates smoothly before sampling height. */
	UFUNCTION(BlueprintPure, Category = "Procedural|Noise")
	float DomainWarpedFBM2D(float X, float Y, float WarpAmplitude = 0.45f, float WarpFrequency = 0.65f, int32 Octaves = 5) const;

	/** Returns the currently initialized seed. */
	UFUNCTION(BlueprintPure, Category = "Procedural|Noise")
	int32 GetSeed() const { return CurrentSeed; }

private:
	static FORCEINLINE float Fade(float T)
	{
		return T * T * T * (T * (T * 6.0f - 15.0f) + 10.0f);
	}

	static FORCEINLINE float Grad2D(int32 Hash, float X, float Y)
	{
		switch (Hash & 7)
		{
		case 0: return  X + Y;
		case 1: return -X + Y;
		case 2: return  X - Y;
		case 3: return -X - Y;
		case 4: return  X;
		case 5: return -X;
		case 6: return  Y;
		default: return -Y;
		}
	}

	int32 CurrentSeed = 202607;
	TArray<uint8> Perm;
};
