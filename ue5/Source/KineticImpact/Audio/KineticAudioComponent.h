#pragma once

#include "CoreMinimal.h"
#include "Components/AudioComponent.h"
#include "KineticAudioComponent.generated.h"

class USoundWaveProcedural;

/** Real-time procedural synthesizer for BMW S65 V8 exhaust note, tire screech, and crash impacts. */
UCLASS(ClassGroup = (Kinetic), meta = (BlueprintSpawnableComponent))
class KINETICIMPACT_API UKineticAudioComponent : public UAudioComponent
{
	GENERATED_BODY()

public:
	UKineticAudioComponent();

	virtual void BeginPlay() override;
	virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;

	void UpdateVehicleAudio(float InRpm, float InThrottle, float InSkid, float InWater, bool bInEngineAlive, bool bInMuted);
	void TriggerImpactSound(float Intensity, FName Kind);

private:
	UPROPERTY(Transient)
	TObjectPtr<USoundWaveProcedural> ProceduralWave;

	float TargetRpm = 850.f;
	float TargetThrottle = 0.f;
	float TargetSkid = 0.f;
	float TargetWater = 0.f;
	bool bEngineAlive = true;
	bool bMuted = false;

	float CrashEnv = 0.f;
	float GlassEnv = 0.f;
	double Phase1 = 0.0;
	double Phase2 = 0.0;
	double Phase3 = 0.0;
	float LpNoise = 0.f;
	float BpPrev = 0.f;
	uint32 RngState = 0x12345678u;

	TArray<int16> PcmBuffer;
	void QueueAudioSamples(int32 NumSamples);
};
