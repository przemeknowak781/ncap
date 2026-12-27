#include "KineticAudioComponent.h"
#include "Sound/SoundWaveProcedural.h"

namespace
{
	constexpr int32 AUDIO_SAMPLE_RATE = 24000;
}

UKineticAudioComponent::UKineticAudioComponent()
{
	PrimaryComponentTick.bCanEverTick = true;
	bAutoActivate = false;
	bIsUISound = true; // Non-spatialized clean cockpit/chase mix
}

void UKineticAudioComponent::BeginPlay()
{
	Super::BeginPlay();

	ProceduralWave = NewObject<USoundWaveProcedural>(this);
	if (ProceduralWave)
	{
		ProceduralWave->SetSampleRate(AUDIO_SAMPLE_RATE);
		ProceduralWave->NumChannels = 1;
		ProceduralWave->Duration = INDEFINITELY_LOOPING_DURATION;
		ProceduralWave->SoundGroup = SOUNDGROUP_Default;
		ProceduralWave->bLooping = false;
		SetSound(ProceduralWave);
		QueueAudioSamples(AUDIO_SAMPLE_RATE / 10);
		Play();
	}
}

void UKineticAudioComponent::UpdateVehicleAudio(float InRpm, float InThrottle, float InSkid, float InWater, bool bInEngineAlive, bool bInMuted)
{
	TargetRpm = FMath::Clamp(InRpm, 700.f, 8400.f);
	TargetThrottle = FMath::Clamp(InThrottle, 0.f, 1.f);
	TargetSkid = FMath::Clamp(InSkid, 0.f, 1.f);
	TargetWater = FMath::Clamp(InWater, 0.f, 1.f);
	bEngineAlive = bInEngineAlive;
	bMuted = bInMuted;
}

void UKineticAudioComponent::TriggerImpactSound(float Intensity, FName Kind)
{
	const float Clamped = FMath::Clamp(Intensity, 0.1f, 1.0f);
	if (Kind == TEXT("glass") || Kind == TEXT("temperedGlass"))
	{
		GlassEnv = FMath::Max(GlassEnv, Clamped);
	}
	else
	{
		CrashEnv = FMath::Max(CrashEnv, Clamped);
	}
}

void UKineticAudioComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
	Super::TickComponent(DeltaTime, TickType, ThisTickFunction);

	if (!ProceduralWave) return;

	// Maintain ~90 ms audio queue ahead of playback
	const int32 QueuedBytes = ProceduralWave->GetAvailableAudioByteCount();
	const int32 TargetBytes = (AUDIO_SAMPLE_RATE / 11) * sizeof(int16);
	if (QueuedBytes < TargetBytes)
	{
		const int32 NeededSamples = FMath::Clamp((TargetBytes - QueuedBytes) / static_cast<int32>(sizeof(int16)), 256, 2400);
		QueueAudioSamples(NeededSamples);
	}
}

void UKineticAudioComponent::QueueAudioSamples(int32 NumSamples)
{
	if (!ProceduralWave || NumSamples <= 0) return;

	PcmBuffer.SetNumUninitialized(NumSamples, EAllowShrinking::No);

	// BMW S65 4.0L V8 firing order fundamental: 4 firings per rev = RPM / 15 Hz
	const double BaseFreq = static_cast<double>(TargetRpm) / 15.0;
	const double InvSr = 1.0 / static_cast<double>(AUDIO_SAMPLE_RATE);

	for (int32 I = 0; I < NumSamples; ++I)
	{
		// Fast xorshift PRNG for noise
		RngState ^= RngState << 13;
		RngState ^= RngState >> 17;
		RngState ^= RngState << 5;
		const float White = (static_cast<int32>(RngState) / 2147483648.f);

		float Sample = 0.f;
		if (!bMuted)
		{
			// 1. S65 V8 Engine Synth (fundamental + 1.5x cross-plane growl + 2x intake roar)
			if (bEngineAlive)
			{
				Phase1 += BaseFreq * InvSr * UE_DOUBLE_TWO_PI;
				Phase2 += BaseFreq * 1.5 * InvSr * UE_DOUBLE_TWO_PI;
				Phase3 += BaseFreq * 2.0 * InvSr * UE_DOUBLE_TWO_PI;
				if (Phase1 > UE_DOUBLE_TWO_PI) Phase1 -= UE_DOUBLE_TWO_PI;
				if (Phase2 > UE_DOUBLE_TWO_PI) Phase2 -= UE_DOUBLE_TWO_PI;
				if (Phase3 > UE_DOUBLE_TWO_PI) Phase3 -= UE_DOUBLE_TWO_PI;

				const float RawV8 = 0.50f * FMath::Sin(static_cast<float>(Phase1))
					+ 0.28f * FMath::Sin(static_cast<float>(Phase2))
					+ 0.22f * FMath::Sin(static_cast<float>(Phase3));
				const float Drive = 1.3f + TargetThrottle * 1.8f;
				const float V8Gain = 0.09f + TargetThrottle * 0.14f;
				Sample += FMath::Tanh(RawV8 * Drive) * V8Gain;
			}

			// 2. Tire screech + water spray
			if (TargetSkid > 0.02f)
			{
				const float ScreechTone = FMath::Sin(static_cast<float>(Phase3 * 9.5)) * 0.6f + White * 0.4f;
				Sample += ScreechTone * TargetSkid * 0.18f;
			}
			if (TargetWater > 0.05f)
			{
				LpNoise += (White - LpNoise) * 0.18f;
				Sample += LpNoise * TargetWater * 0.14f;
			}

			// 3. Metallic crash thud & crunch
			if (CrashEnv > 0.002f)
			{
				LpNoise += (White - LpNoise) * 0.25f;
				Sample += (LpNoise * 0.75f + White * 0.25f) * CrashEnv * 0.65f;
				CrashEnv *= 0.99935f;
			}

			// 4. Glass shatter sparkle
			if (GlassEnv > 0.002f)
			{
				const float Hp = White - BpPrev;
				BpPrev = White;
				Sample += Hp * GlassEnv * 0.35f;
				GlassEnv *= 0.9991f;
			}
		}

		const float Clamped = FMath::Clamp(Sample, -0.95f, 0.95f);
		PcmBuffer[I] = static_cast<int16>(Clamped * 32767.f);
	}

	ProceduralWave->QueueAudio(reinterpret_cast<const uint8*>(PcmBuffer.GetData()), NumSamples * sizeof(int16));
}
