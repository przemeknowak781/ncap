#pragma once

#include "CoreMinimal.h"
#include "GameFramework/HUD.h"
#include "KineticHUD.generated.h"

class AKineticCarActor;
class AKineticWorldActor;

/** Euro NCAP & Road-Safety Telemetry HUD: Speedometer, 4-Wheel Suspension, 200ms Crash Pulse Graph, Energy Balance. */
UCLASS()
class KINETICIMPACT_API AKineticHUD : public AHUD
{
	GENERATED_BODY()

public:
	virtual void DrawHUD() override;

private:
	void DrawPanel(float X, float Y, float W, float H, const FLinearColor& Bg, const FLinearColor& Border);
	void DrawBar(float X, float Y, float W, float H, float Frac, const FLinearColor& Fill, const FLinearColor& Bg);
	void DrawTopHeader(AKineticCarActor* Car, AKineticWorldActor* World, float Sw);
	void DrawSpeedometerPanel(AKineticCarActor* Car, float Sw, float Sh);
	void DrawSuspensionAndIntegrityPanel(AKineticCarActor* Car, float Sw, float Sh);
	void DrawCrashAnalyticsPanel(AKineticCarActor* Car, float Sw, float Sh);
};
