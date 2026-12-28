#include "World/PerlinNoise.h"

UPerlinNoiseGenerator::UPerlinNoiseGenerator()
{
	InitializeSeed(CurrentSeed);
}

void UPerlinNoiseGenerator::InitializeSeed(int32 InSeed)
{
	CurrentSeed = InSeed;

	TArray<uint8> BaseTable;
	BaseTable.SetNumUninitialized(256);
	for (int32 i = 0; i < 256; ++i)
	{
		BaseTable[i] = static_cast<uint8>(i);
	}

	FRandomStream Stream(InSeed);
	for (int32 i = 255; i > 0; --i)
	{
		const int32 j = Stream.RandRange(0, i);
		Swap(BaseTable[i], BaseTable[j]);
	}

	Perm.SetNumUninitialized(512);
	for (int32 i = 0; i < 512; ++i)
	{
		Perm[i] = BaseTable[i & 255];
	}
}

float UPerlinNoiseGenerator::Noise2D(float X, float Y) const
{
	if (Perm.Num() < 512)
	{
		return 0.0f;
	}

	const int32 Xi = FMath::FloorToInt(X) & 255;
	const int32 Yi = FMath::FloorToInt(Y) & 255;

	const float Xf = X - FMath::FloorToFloat(X);
	const float Yf = Y - FMath::FloorToFloat(Y);

	const float U = Fade(Xf);
	const float V = Fade(Yf);

	const int32 AA = Perm[Perm[Xi] + Yi];
	const int32 AB = Perm[Perm[Xi] + Yi + 1];
	const int32 BA = Perm[Perm[Xi + 1] + Yi];
	const int32 BB = Perm[Perm[Xi + 1] + Yi + 1];

	const float X1 = FMath::Lerp(Grad2D(AA, Xf, Yf), Grad2D(BA, Xf - 1.0f, Yf), U);
	const float X2 = FMath::Lerp(Grad2D(AB, Xf, Yf - 1.0f), Grad2D(BB, Xf - 1.0f, Yf - 1.0f), U);

	return FMath::Lerp(X1, X2, V);
}

float UPerlinNoiseGenerator::FBM2D(float X, float Y, int32 Octaves, float Lacunarity, float Gain) const
{
	float Sum = 0.0f;
	float Amplitude = 0.5f;
	float Frequency = 1.0f;
	float Norm = 0.0f;

	const int32 SafeOctaves = FMath::Clamp(Octaves, 1, 10);
	for (int32 i = 0; i < SafeOctaves; ++i)
	{
		Sum += Amplitude * Noise2D(X * Frequency, Y * Frequency);
		Norm += Amplitude;
		Amplitude *= Gain;
		Frequency *= Lacunarity;
	}

	return (Norm > KINDA_SMALL_NUMBER) ? (Sum / Norm) : 0.0f;
}

float UPerlinNoiseGenerator::Ridged2D(float X, float Y, int32 Octaves, float Lacunarity, float Gain) const
{
	float Sum = 0.0f;
	float Amplitude = 0.5f;
	float Frequency = 1.0f;
	float Norm = 0.0f;

	const int32 SafeOctaves = FMath::Clamp(Octaves, 1, 8);
	for (int32 i = 0; i < SafeOctaves; ++i)
	{
		const float N = 1.0f - FMath::Abs(Noise2D(X * Frequency, Y * Frequency));
		Sum += Amplitude * N * N;
		Norm += Amplitude;
		Amplitude *= Gain;
		Frequency *= Lacunarity;
	}

	return (Norm > KINDA_SMALL_NUMBER) ? (Sum / Norm) : 0.0f;
}

float UPerlinNoiseGenerator::DomainWarpedFBM2D(float X, float Y, float WarpAmplitude, float WarpFrequency, int32 Octaves) const
{
	const float WarpX = FBM2D(X * WarpFrequency + 11.4f, Y * WarpFrequency - 7.1f, 3) * WarpAmplitude;
	const float WarpY = FBM2D(X * WarpFrequency - 21.8f, Y * WarpFrequency + 13.7f, 3) * WarpAmplitude;
	return FBM2D(X + WarpX, Y + WarpY, Octaves);
}
