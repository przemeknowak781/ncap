#include "KineticHUD.h"
#include "Vehicle/KineticCarActor.h"
#include "World/KineticWorldActor.h"

#include "Engine/Canvas.h"
#include "Engine/Engine.h"
#include "GameFramework/PlayerController.h"

using namespace KineticSim;

void AKineticHUD::DrawPanel(float X, float Y, float W, float H, const FLinearColor& Bg, const FLinearColor& Border)
{
	DrawRect(Bg, X, Y, W, H);
	DrawLine(X, Y, X + W, Y, Border, 1.5f);
	DrawLine(X, Y + H, X + W, Y + H, Border, 1.5f);
	DrawLine(X, Y, X, Y + H, Border, 1.5f);
	DrawLine(X + W, Y, X + W, Y + H, Border, 1.5f);
}

void AKineticHUD::DrawBar(float X, float Y, float W, float H, float Frac, const FLinearColor& Fill, const FLinearColor& Bg)
{
	DrawRect(Bg, X, Y, W, H);
	const float Clamped = FMath::Clamp(Frac, 0.f, 1.f);
	if (Clamped > 0.001f)
	{
		DrawRect(Fill, X, Y, W * Clamped, H);
	}
}

void AKineticHUD::DrawHUD()
{
	Super::DrawHUD();

	if (!Canvas || !GEngine) return;
	APlayerController* PC = GetOwningPlayerController();
	if (!PC) return;

	AKineticCarActor* Car = Cast<AKineticCarActor>(PC->GetPawn());
	if (!Car || !Car->bShowHUD) return;

	AKineticWorldActor* World = Car->WorldManager;
	const float Sw = Canvas->ClipX;
	const float Sh = Canvas->ClipY;

	DrawTopHeader(Car, World, Sw);
	DrawSpeedometerPanel(Car, Sw, Sh);
	DrawSuspensionAndIntegrityPanel(Car, Sw, Sh);
	DrawCrashAnalyticsPanel(Car, Sw, Sh);
}

void AKineticHUD::DrawTopHeader(AKineticCarActor* Car, AKineticWorldActor* World, float Sw)
{
	UFont* Font = GEngine->GetSmallFont();
	UFont* MedFont = GEngine->GetMediumFont();
	const FLinearColor PanelBg(0.03f, 0.05f, 0.10f, 0.78f);
	const FLinearColor Border(0.22f, 0.74f, 0.97f, 0.45f);

	DrawPanel(16.f, 14.f, Sw - 32.f, 84.f, PanelBg, Border);

	const FString Title = World ? World->CurrentScenarioTitle : TEXT("KINETIC IMPACT — BMW M3 GTS 960 Hz");
	DrawText(Title, FLinearColor(0.96f, 0.98f, 1.0f), 28.f, 22.f, MedFont, 1.05f);

	// Right status strip (Barrier, HDRI, Camera, Mesh View, Time Scale)
	const FString CamNames[4] = { TEXT("Poscig"), TEXT("Maska"), TEXT("Boczny Crash"), TEXT("Orbit") };
	const FString ViewNames[3] = { TEXT("Normalny"), TEXT("X-Ray"), TEXT("Szkielet 960Hz") };
	const FString StatusStr = FString::Printf(
		TEXT("[B] Bariera: %s  |  [L] Swiatlo: %s  |  [C] Kamera: %s  |  [V] Siatka: %s  |  [T] Tempo: %.0f%%"),
		World ? *World->GetBarrierModeName() : TEXT("-"),
		World ? *World->GetLightingPresetName() : TEXT("-"),
		*CamNames[static_cast<int32>(Car->CameraMode)],
		*ViewNames[static_cast<int32>(Car->MeshViewMode)],
		Car->SimTimeScale * 100.f);
	DrawText(StatusStr, FLinearColor(0.56f, 0.85f, 0.98f), 28.f, 46.f, Font, 1.0f);

	// Quick actions line
	FString ActionLine = TEXT("[1-6] Scenariusze  |  [R] Reset  |  [U] Maska  |  [H] HUD   ||   Testy: ");
	if (World)
	{
		for (int32 I = 0; I < World->CurrentActions.Num(); ++I)
		{
			ActionLine += FString::Printf(TEXT("[F%d] %s  "), I + 1, *World->CurrentActions[I].Label);
		}
	}
	DrawText(ActionLine, FLinearColor(0.95f, 0.78f, 0.28f), 28.f, 68.f, Font, 0.98f);
}

void AKineticHUD::DrawSpeedometerPanel(AKineticCarActor* Car, float Sw, float Sh)
{
	UFont* Font = GEngine->GetSmallFont();
	UFont* LargeFont = GEngine->GetLargeFont();
	const FKineticSoftBodyCar& SC = Car->SoftCar;

	const float W = 320.f;
	const float H = 195.f;
	const float X = 16.f;
	const float Y = Sh - H - 16.f;
	DrawPanel(X, Y, W, H, FLinearColor(0.03f, 0.05f, 0.10f, 0.82f), FLinearColor(0.22f, 0.74f, 0.97f, 0.45f));

	// Digital speed + gear
	DrawText(FString::Printf(TEXT("%3.0f"), SC.SpeedKmh), FLinearColor(0.98f, 0.99f, 1.0f), X + 18.f, Y + 12.f, LargeFont, 2.2f);
	DrawText(TEXT("km/h"), FLinearColor(0.58f, 0.64f, 0.72f), X + 135.f, Y + 34.f, Font, 1.15f);
	DrawText(FString::Printf(TEXT("BIEG: %s"), *SC.Gear), FLinearColor(0.98f, 0.75f, 0.14f), X + 218.f, Y + 18.f, LargeFont, 1.15f);
	DrawText(FString::Printf(TEXT("%.0f RPM"), SC.Rpm), FLinearColor(0.75f, 0.82f, 0.90f), X + 218.f, Y + 46.f, Font, 1.0f);

	// RPM bar
	const float RpmFrac = static_cast<float>((SC.Rpm - 700.0) / 6500.0);
	const FLinearColor RpmCol = (RpmFrac > 0.82f) ? FLinearColor(0.94f, 0.27f, 0.27f) : FLinearColor(0.22f, 0.74f, 0.97f);
	DrawBar(X + 16.f, Y + 72.f, W - 32.f, 10.f, RpmFrac, RpmCol, FLinearColor(0.12f, 0.16f, 0.24f));

	// Surface & Kinetic energy
	DrawText(FString::Printf(TEXT("NAWIERZCHNIA: %s (mu=%.2f)"), *SC.CurrentSurface.Label, SC.CurrentSurface.Mu),
		FLinearColor(0.56f, 0.88f, 0.98f), X + 16.f, Y + 90.f, Font, 0.98f);
	DrawText(FString::Printf(TEXT("Ek: %.0f kJ  |  Upadek z: %.1f m  |  G: %.1f G (Peak %.1f G)"),
		SC.GetKineticEnergyKJ(), SC.GetEquivalentDropMeters(), SC.LiveG, SC.PeakG),
		FLinearColor(0.90f, 0.92f, 0.96f), X + 16.f, Y + 110.f, Font, 0.92f);

	// Driver aids badges (ABS / ESP / Tires / Aquaplaning)
	const FLinearColor OnCol(0.13f, 0.77f, 0.37f);
	const FLinearColor ActCol(0.98f, 0.62f, 0.04f);
	const FLinearColor OffCol(0.45f, 0.48f, 0.55f);
	const FLinearColor WarnCol(0.94f, 0.27f, 0.27f);

	DrawText(FString::Printf(TEXT("[K] ABS: %s"), SC.bAbsActive ? TEXT("AKTYWNY!") : (SC.bAbsEnabled ? TEXT("WL") : TEXT("WYL"))),
		SC.bAbsActive ? ActCol : (SC.bAbsEnabled ? OnCol : OffCol), X + 16.f, Y + 134.f, Font, 1.0f);
	DrawText(FString::Printf(TEXT("[J] ESP: %s"), SC.bEspActive ? TEXT("AKTYWNY!") : (SC.bEspEnabled ? TEXT("WL") : TEXT("WYL"))),
		SC.bEspActive ? ActCol : (SC.bEspEnabled ? OnCol : OffCol), X + 160.f, Y + 134.f, Font, 1.0f);
	DrawText(FString::Printf(TEXT("[N] OPONY: %s"), SC.bWornTires ? TEXT("LYSE 1.6mm") : TEXT("NOWE 8.0mm")),
		SC.bWornTires ? WarnCol : OnCol, X + 16.f, Y + 154.f, Font, 1.0f);

	if (SC.bAquaplaningActive)
	{
		DrawText(TEXT("!! AQUAPLANING !!"), WarnCol, X + 175.f, Y + 154.f, Font, 1.05f);
	}
	else if (SC.BrakingMeasure.bActive || SC.BrakingMeasure.bCompleted)
	{
		const double Dist = SC.BrakingMeasure.bCompleted ? SC.BrakingMeasure.FinalDistance : SC.BrakingMeasure.Distance;
		DrawText(FString::Printf(TEXT("HAMOWANIE: %.1f m (z %.0f km/h)"), Dist, SC.BrakingMeasure.StartSpeedKmh),
			ActCol, X + 16.f, Y + 172.f, Font, 0.98f);
	}
	else
	{
		DrawText(TEXT("WASD/Strzalki: Jazda | Spacja: Reczny | [M] Audio"),
			FLinearColor(0.55f, 0.62f, 0.72f), X + 16.f, Y + 172.f, Font, 0.90f);
	}
}

void AKineticHUD::DrawSuspensionAndIntegrityPanel(AKineticCarActor* Car, float Sw, float Sh)
{
	UFont* Font = GEngine->GetSmallFont();
	const FKineticSoftBodyCar& SC = Car->SoftCar;

	const float W = 330.f;
	const float H = 205.f;
	const float X = Sw - W - 16.f;
	const float Y = Sh - H - 16.f;
	DrawPanel(X, Y, W, H, FLinearColor(0.03f, 0.05f, 0.10f, 0.82f), FLinearColor(0.22f, 0.74f, 0.97f, 0.45f));

	DrawText(TEXT("ZAWIESZENIE M-SPORT (4 KOLA) & INTEGRALNOSC 960 Hz"), FLinearColor(0.56f, 0.88f, 0.98f), X + 14.f, Y + 10.f, Font, 0.94f);

	const TCHAR* WLabels[4] = { TEXT("FL"), TEXT("FR"), TEXT("RL"), TEXT("RR") };
	for (int32 I = 0; I < 4 && I < SC.Wheels.Num(); ++I)
	{
		const FSoftWheel& Wl = SC.Wheels[I];
		const float RowY = Y + 32.f + I * 18.f;
		const FLinearColor Col = Wl.bDetached ? FLinearColor(0.94f, 0.27f, 0.27f)
			: (Wl.bAquaplaning ? FLinearColor(0.22f, 0.74f, 0.97f) : FLinearColor(0.13f, 0.77f, 0.37f));
		DrawText(FString::Printf(TEXT("%s"), WLabels[I]), Col, X + 14.f, RowY, Font, 0.95f);
		DrawBar(X + 42.f, RowY + 2.f, 110.f, 10.f, static_cast<float>(Wl.Compression), FLinearColor(0.98f, 0.75f, 0.14f), FLinearColor(0.12f, 0.16f, 0.24f));
		DrawBar(X + 160.f, RowY + 2.f, 80.f, 10.f, static_cast<float>(Wl.GripUsage), Col, FLinearColor(0.12f, 0.16f, 0.24f));
		DrawText(FString::Printf(TEXT("%.0f%%"), Wl.Pressure * 100.0), FLinearColor(0.8f, 0.85f, 0.92f), X + 248.f, RowY, Font, 0.9f);
	}

	// Zone Integrity
	const float IntY = Y + 112.f;
	const double FrontI = SC.GetZoneIntegrity(EZoneType::Front);
	const double CabinI = SC.GetZoneIntegrity(EZoneType::Cabin);
	const double RearI = SC.GetZoneIntegrity(EZoneType::Rear);

	auto DrawIntRow = [&](float RowY, const TCHAR* Name, double Val)
	{
		const FLinearColor Col = Val > 0.75 ? FLinearColor(0.13f, 0.77f, 0.37f)
			: (Val > 0.45 ? FLinearColor(0.98f, 0.62f, 0.04f) : FLinearColor(0.94f, 0.27f, 0.27f));
		DrawText(FString::Printf(TEXT("%-11s %3.0f%%"), Name, Val * 100.0), FLinearColor(0.88f, 0.92f, 0.96f), X + 14.f, RowY, Font, 0.92f);
		DrawBar(X + 140.f, RowY + 2.f, 174.f, 10.f, static_cast<float>(Val), Col, FLinearColor(0.12f, 0.16f, 0.24f));
	};
	DrawIntRow(IntY,        TEXT("Strefa przod"), FrontI);
	DrawIntRow(IntY + 18.f, TEXT("Kabina SRS"),   CabinI);
	DrawIntRow(IntY + 36.f, TEXT("Tyl / Bagaz"),  RearI);

	const FBeamStats Stats = SC.GetBeamStats();
	DrawText(FString::Printf(TEXT("BELKI (%d): Cale %d | Zgiete %d | Zerwane %d"),
		Stats.Total, Stats.Intact, Stats.Deformed, Stats.Broken),
		FLinearColor(0.76f, 0.82f, 0.90f), X + 14.f, Y + 168.f, Font, 0.88f);

	DrawText(FString::Printf(TEXT("V8: %s | SRS: %s | Chlodnica: %s"),
		SC.bEngineAlive ? TEXT("OK") : TEXT("STOP"),
		SC.bAirbagsDeployed ? TEXT("ODPALONE!") : TEXT("GOTOWE"),
		SC.bRadiatorDamaged ? TEXT("WYCIEK") : TEXT("OK")),
		SC.bAirbagsDeployed ? FLinearColor(0.98f, 0.45f, 0.09f) : FLinearColor(0.65f, 0.74f, 0.84f),
		X + 14.f, Y + 186.f, Font, 0.88f);
}

void AKineticHUD::DrawCrashAnalyticsPanel(AKineticCarActor* Car, float Sw, float Sh)
{
	const FKineticSoftBodyCar& SC = Car->SoftCar;
	if (!SC.Pulse.bInitialized && !SC.bMajorCrashDetected) return;

	UFont* Font = GEngine->GetSmallFont();
	const float W = 330.f;
	const float H = 228.f;
	const float X = Sw - W - 16.f;
	const float Y = 112.f;

	DrawPanel(X, Y, W, H, FLinearColor(0.04f, 0.05f, 0.11f, 0.86f), FLinearColor(0.98f, 0.45f, 0.09f, 0.65f));
	DrawText(TEXT("CRASH PULSE (200 ms, 100 Hz) & BILANS ENERGII"), FLinearColor(0.98f, 0.65f, 0.22f), X + 12.f, Y + 10.f, Font, 0.94f);

	const FCrashPulseReport Rep = SC.Pulse.BuildReport();
	if (Rep.bValid && Rep.G.Num() > 1)
	{
		DrawText(FString::Printf(TEXT("Peak: %.1f G @ %.0f ms  |  dv: %.1f km/h  |  Zgniot: %.2f m"),
			Rep.PeakG, Rep.PeakMs, Rep.DeltaKmh, SC.CrashMetrics.PeakCrushM),
			FLinearColor(0.96f, 0.97f, 1.0f), X + 12.f, Y + 28.f, Font, 0.90f);

		// Plot 200 ms G-force curve
		const float Gx = X + 14.f;
		const float Gy = Y + 48.f;
		const float Gw = W - 28.f;
		const float Gh = 86.f;
		DrawRect(FLinearColor(0.02f, 0.03f, 0.07f, 0.92f), Gx, Gy, Gw, Gh);

		const double MaxG = FMath::Max(40.0, Rep.PeakG * 1.15);
		// Horizontal reference lines (20G, 40G)
		for (double RefG : { 20.0, 40.0 })
		{
			if (RefG < MaxG)
			{
				const float Ly = Gy + Gh - static_cast<float>((RefG / MaxG) * Gh);
				DrawLine(Gx, Ly, Gx + Gw, Ly, FLinearColor(0.25f, 0.30f, 0.40f, 0.6f), 1.f);
			}
		}

		const int32 N = Rep.G.Num();
		for (int32 I = 1; I < N; ++I)
		{
			const float X0 = Gx + (static_cast<float>(I - 1) / static_cast<float>(N - 1)) * Gw;
			const float X1 = Gx + (static_cast<float>(I) / static_cast<float>(N - 1)) * Gw;
			const float Y0 = Gy + Gh - static_cast<float>(ClampD(Rep.G[I - 1] / MaxG, 0.0, 1.0) * Gh);
			const float Y1 = Gy + Gh - static_cast<float>(ClampD(Rep.G[I] / MaxG, 0.0, 1.0) * Gh);
			DrawLine(X0, Y0, X1, Y1, FLinearColor(0.98f, 0.42f, 0.14f, 1.f), 2.0f);
		}
	}

	// Energy Balance readout
	if (SC.bEnergyInitialized)
	{
		const FEnergyReport E = SC.Energy.BuildReport(SC.Nodes, SC.Beams, SC.Basis, SC.CrashMetrics);
		const float Ey = Y + 142.f;
		DrawText(FString::Printf(TEXT("Energia start: %5.1f kJ  |  Pozostala: %5.1f kJ"), E.Initial / 1000.0, E.Remaining / 1000.0),
			FLinearColor(0.86f, 0.91f, 0.97f), X + 12.f, Ey, Font, 0.88f);
		DrawText(FString::Printf(TEXT("Plastyka nadw.: %4.1f kJ  |  Honeycomb: %4.1f kJ"), E.Plastic / 1000.0, E.Barrier / 1000.0),
			FLinearColor(0.98f, 0.78f, 0.28f), X + 12.f, Ey + 17.f, Font, 0.88f);
		DrawText(FString::Printf(TEXT("Tlumienie:      %4.1f kJ  |  Kontakt:   %4.1f kJ"), E.Damping / 1000.0, E.Contact / 1000.0),
			FLinearColor(0.66f, 0.80f, 0.92f), X + 12.f, Ey + 34.f, Font, 0.88f);
		DrawText(FString::Printf(TEXT("Zerwania:       %4.1f kJ  |  Skok wkl.: %.0f mm"), E.Fracture / 1000.0, E.Stroke * 1000.0),
			FLinearColor(0.66f, 0.80f, 0.92f), X + 12.f, Ey + 51.f, Font, 0.88f);
		DrawText(FString::Printf(TEXT("Predkosc zderz.: %.1f km/h (spadek z %.1f m)"),
			SC.MajorCrashSpeedKmh, SC.GetEquivalentDropMeters(SC.MajorCrashSpeedKmh)),
			FLinearColor(0.96f, 0.45f, 0.35f), X + 12.f, Ey + 68.f, Font, 0.88f);
	}
}
