#include "KineticCarActor.h"
#include "World/KineticWorldActor.h"
#include "Audio/KineticAudioComponent.h"

#include "ProceduralMeshComponent.h"
#include "Components/SpotLightComponent.h"
#include "Camera/CameraComponent.h"
#include "GameFramework/SpringArmComponent.h"
#include "GameFramework/PlayerController.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Engine/StaticMesh.h"
#include "StaticMeshResources.h"
#include "DrawDebugHelpers.h"
#include "EngineUtils.h"
#include "AssetRegistry/AssetRegistryModule.h"
#include "HAL/IConsoleManager.h"
#include "HAL/FileManager.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "UnrealClient.h"
#include "HighResScreenshot.h"

using namespace KineticSim;
using namespace KineticGeo;
using namespace KineticDeform;
using namespace KineticMech;

namespace
{
	FORCEINLINE double SmoothstepD(double Edge0, double Edge1, double X)
	{
		const double T = FMath::Clamp((X - Edge0) / FMath::Max(1e-9, Edge1 - Edge0), 0.0, 1.0);
		return T * T * (3.0 - 2.0 * T);
	}

	/** Emit a subdivided box into a SIM-space FTriBucket with strict CCW outward winding. */
	void AppendSimBoxToBucket(
		FTriBucket& Bucket,
		const FVector3d& CenterSim,
		const FVector3d& HalfExtentsSim,
		int32 SubDivX = 2,
		int32 SubDivY = 2,
		int32 SubDivZ = 2)
	{
		auto EmitFace = [&](const FVector3d& Origin, const FVector3d& AxisU, const FVector3d& AxisV, const FVector3d& Normal, int32 Nu, int32 Nv)
		{
			for (int32 J = 0; J < Nv; ++J)
			{
				const double V0 = static_cast<double>(J) / Nv;
				const double V1 = static_cast<double>(J + 1) / Nv;
				for (int32 I = 0; I < Nu; ++I)
				{
					const double U0 = static_cast<double>(I) / Nu;
					const double U1 = static_cast<double>(I + 1) / Nu;

					const FVector3d P00 = Origin + AxisU * U0 + AxisV * V0;
					const FVector3d P10 = Origin + AxisU * U1 + AxisV * V0;
					const FVector3d P01 = Origin + AxisU * U0 + AxisV * V1;
					const FVector3d P11 = Origin + AxisU * U1 + AxisV * V1;

					auto PushTri = [&](const FVector3d& A, const FVector3d& B, const FVector3d& C,
						const FVector2d& UA, const FVector2d& UB, const FVector2d& UC)
					{
						const FVector3d Fn = FVector3d::CrossProduct(B - A, C - A);
						if (FVector3d::DotProduct(Fn, Normal) >= 0.0)
						{
							Bucket.Pos.Add(A); Bucket.Pos.Add(B); Bucket.Pos.Add(C);
							Bucket.Norm.Add(Normal); Bucket.Norm.Add(Normal); Bucket.Norm.Add(Normal);
							Bucket.UV.Add(UA); Bucket.UV.Add(UB); Bucket.UV.Add(UC);
						}
						else
						{
							Bucket.Pos.Add(A); Bucket.Pos.Add(C); Bucket.Pos.Add(B);
							Bucket.Norm.Add(Normal); Bucket.Norm.Add(Normal); Bucket.Norm.Add(Normal);
							Bucket.UV.Add(UA); Bucket.UV.Add(UC); Bucket.UV.Add(UB);
						}
					};

					PushTri(P00, P01, P10, FVector2d(U0, V0), FVector2d(U0, V1), FVector2d(U1, V0));
					PushTri(P10, P01, P11, FVector2d(U1, V0), FVector2d(U0, V1), FVector2d(U1, V1));
				}
			}
		};

		const FVector3d Mn = CenterSim - HalfExtentsSim;
		const FVector3d Sz = HalfExtentsSim * 2.0;
		EmitFace(FVector3d(Mn.X, Mn.Y + Sz.Y, Mn.Z), FVector3d(Sz.X, 0, 0), FVector3d(0, 0, Sz.Z), FVector3d(0, 1, 0), SubDivX, SubDivZ);
		EmitFace(FVector3d(Mn.X, Mn.Y, Mn.Z + Sz.Z), FVector3d(Sz.X, 0, 0), FVector3d(0, 0, -Sz.Z), FVector3d(0, -1, 0), SubDivX, SubDivZ);
		EmitFace(FVector3d(Mn.X, Mn.Y, Mn.Z + Sz.Z), FVector3d(Sz.X, 0, 0), FVector3d(0, Sz.Y, 0), FVector3d(0, 0, 1), SubDivX, SubDivY);
		EmitFace(FVector3d(Mn.X + Sz.X, Mn.Y, Mn.Z), FVector3d(-Sz.X, 0, 0), FVector3d(0, Sz.Y, 0), FVector3d(0, 0, -1), SubDivX, SubDivY);
		EmitFace(FVector3d(Mn.X + Sz.X, Mn.Y, Mn.Z + Sz.Z), FVector3d(0, 0, -Sz.Z), FVector3d(0, Sz.Y, 0), FVector3d(1, 0, 0), SubDivZ, SubDivY);
		EmitFace(FVector3d(Mn.X, Mn.Y, Mn.Z), FVector3d(0, 0, Sz.Z), FVector3d(0, Sz.Y, 0), FVector3d(-1, 0, 0), SubDivZ, SubDivY);
	}

	void BuildStaticBoxUE(
		TArray<FVector>& Verts,
		TArray<int32>& Tris,
		TArray<FVector>& Normals,
		TArray<FVector2D>& UVs,
		TArray<FLinearColor>& Colors,
		const FVector3d& CenterSim,
		const FVector3d& HalfSim,
		const FLinearColor& Col)
	{
		FTriBucket B;
		AppendSimBoxToBucket(B, CenterSim, HalfSim, 1, 1, 1);
		const int32 Base = Verts.Num();
		for (int32 I = 0; I < B.Pos.Num(); ++I)
		{
			Verts.Add(SimToUE(B.Pos[I].X, B.Pos[I].Y, B.Pos[I].Z));
			Normals.Add(SimDirToUE(B.Norm[I].X, B.Norm[I].Y, B.Norm[I].Z).GetSafeNormal());
			UVs.Add(FVector2D(B.UV[I].X, B.UV[I].Y));
			Colors.Add(Col);
		}
		for (int32 I = 0; I + 2 < B.Pos.Num(); I += 3)
		{
			// SimToUE mirror maps SIM CCW directly to UE front-facing CW
			Tris.Add(Base + I);
			Tris.Add(Base + I + 1);
			Tris.Add(Base + I + 2);
		}
	}

	void BuildFallbackWheelCylinder(
		UProceduralMeshComponent* Comp,
		int32 SectionIdx,
		float RadiusCm,
		float WidthCm,
		int32 Segs,
		const FLinearColor& Color,
		UMaterialInterface* Mat)
	{
		TArray<FVector> Verts, Normals;
		TArray<int32> Tris;
		TArray<FVector2D> UVs;
		TArray<FLinearColor> Colors;
		TArray<FProcMeshTangent> Tangents;
		const float HalfW = WidthCm * 0.5f;

		for (int32 I = 0; I <= Segs; ++I)
		{
			const float T = static_cast<float>(I) / Segs;
			const float Ang = T * UE_TWO_PI;
			const float Cx = FMath::Cos(Ang), Sz = FMath::Sin(Ang);
			const FVector N(Cx, 0.f, Sz);
			Verts.Add(FVector(Cx * RadiusCm, -HalfW, Sz * RadiusCm)); Normals.Add(N); UVs.Add(FVector2D(T, 0.f)); Colors.Add(Color);
			Verts.Add(FVector(Cx * RadiusCm,  HalfW, Sz * RadiusCm)); Normals.Add(N); UVs.Add(FVector2D(T, 1.f)); Colors.Add(Color);
		}
		for (int32 I = 0; I < Segs; ++I)
		{
			const int32 A = I * 2;
			Tris.Add(A); Tris.Add(A + 2); Tris.Add(A + 1);
			Tris.Add(A + 1); Tris.Add(A + 2); Tris.Add(A + 3);
		}
		for (int32 Side = 0; Side < 2; ++Side)
		{
			const float Y = Side ? HalfW : -HalfW;
			const FVector N(0.f, Side ? 1.f : -1.f, 0.f);
			const int32 CIdx = Verts.Num();
			Verts.Add(FVector(0.f, Y, 0.f)); Normals.Add(N); UVs.Add(FVector2D(0.5f, 0.5f)); Colors.Add(Color);
			const int32 RStart = Verts.Num();
			for (int32 I = 0; I <= Segs; ++I)
			{
				const float Ang = (static_cast<float>(I) / Segs) * UE_TWO_PI;
				const float Cx = FMath::Cos(Ang), Sz = FMath::Sin(Ang);
				Verts.Add(FVector(Cx * RadiusCm, Y, Sz * RadiusCm)); Normals.Add(N); UVs.Add(FVector2D(0.5f + Cx * 0.5f, 0.5f + Sz * 0.5f)); Colors.Add(Color);
			}
			for (int32 I = 0; I < Segs; ++I)
			{
				if (Side == 0) { Tris.Add(CIdx); Tris.Add(RStart + I); Tris.Add(RStart + I + 1); }
				else           { Tris.Add(CIdx); Tris.Add(RStart + I + 1); Tris.Add(RStart + I); }
			}
		}
		Comp->CreateMeshSection_LinearColor(SectionIdx, Verts, Tris, Normals, UVs, Colors, Tangents, false);
		if (Mat) Comp->SetMaterial(SectionIdx, Mat);
	}

	/** Convert SIM CCW indices directly to UE front-facing CW (SimToUE mirrors handedness!). */
	void BuildUETrianglesFromSimIndices(const TArray<int32>& SimIndices, TArray<int32>& OutUETris)
	{
		OutUETris = SimIndices;
	}

	AKineticCarActor* FindActiveKineticCar(UWorld* World)
	{
		if (!World) return nullptr;
		for (TActorIterator<AKineticCarActor> It(World); It; ++It)
		{
			return *It;
		}
		return nullptr;
	}

	// =========================================================================
	// 6-ACT CINEMATIC SHOWCASE DIRECTOR & DETERMINISTIC 1920x1080 HD RECORDER
	// =========================================================================
	struct FKineticCinemaDirector
	{
		bool bActive = false;
		bool bRecording = false;
		int32 ActIndex = 0;
		int32 ActFrame = 0;
		int32 GlobalFrame = 0;
		int32 WarmupTicks = 0;
		bool bWaitingForShot = false;
		double LiveTimeAccum = 0.0;
		FString OutputDir;
		FString TelemetryCsv;

		static constexpr int32 NumActs = 6;
		static constexpr int32 ActFrames[NumActs] = { 48, 84, 72, 72, 60, 48 }; // Total: 384 frames @ 24fps = 16.0s tight cinema reel!
		static constexpr double FrameDt24 = 1.0 / 24.0;

		static double EaseInOut(double T)
		{
			const double C = FMath::Clamp(T, 0.0, 1.0);
			return C * C * (3.0 - 2.0 * C);
		}

		static void SetLighting(AKineticWorldActor* WM, EKineticLightingPreset Desired)
		{
			if (!WM) return;
			for (int32 Guard = 0; Guard < 4 && WM->LightingPreset != Desired; ++Guard)
			{
				WM->CycleLightingPreset();
			}
		}

		void Start(AKineticCarActor* Car, bool bInRecord)
		{
			if (!Car || !Car->WorldManager) return;
			bActive = true;
			bRecording = bInRecord;
			ActIndex = 0;
			ActFrame = 0;
			GlobalFrame = 0;
			bWaitingForShot = false;
			LiveTimeAccum = 0.0;
			TelemetryCsv = TEXT("frame,act,speed_kmh,peak_g,crush_m,energy_kj,hc_mm,bent_beams,broken_beams,hood_off,xray\n");

			if (bRecording)
			{
				OutputDir = FPaths::ProjectSavedDir() / TEXT("ShowcaseFrames");
				IFileManager::Get().MakeDirectory(*OutputDir, true);
				TArray<FString> OldFiles;
				IFileManager::Get().FindFiles(OldFiles, *(OutputDir / TEXT("*")), true, false);
				for (const FString& F : OldFiles) IFileManager::Get().Delete(*(OutputDir / F));
				Car->bShowHUD = false;
			}
			Car->bAudioMuted = bRecording;
			SetupAct(Car, 0);
		}

		void Stop(AKineticCarActor* Car)
		{
			if (!bActive) return;
			if (bRecording)
			{
				FFileHelper::SaveStringToFile(TelemetryCsv, *(OutputDir / TEXT("telemetry.csv")));
				FFileHelper::SaveStringToFile(FString::Printf(TEXT("OK %d\n"), GlobalFrame), *(OutputDir / TEXT("done.txt")));
				GIsHighResScreenshot = false;
				if (Car) Car->bShowHUD = true;
			}
			bActive = false;
			bRecording = false;
			bWaitingForShot = false;
			if (Car)
			{
				Car->bHoodRemoved = false;
				Car->MeshViewMode = EKineticMeshViewMode::Normal;
				Car->BodyMesh->SetVisibility(true);
				Car->CameraMode = EKineticCameraMode::Chase;
				Car->SimTimeScale = 1.0f;
			}
		}

		void SetupAct(AKineticCarActor* Car, int32 InAct)
		{
			AKineticWorldActor* WM = Car->WorldManager;
			ActIndex = InAct;
			ActFrame = 0;
			WarmupTicks = bRecording ? 4 : 0;
			Car->bHoodRemoved = false;
			Car->MeshViewMode = EKineticMeshViewMode::Normal;
			Car->BodyMesh->SetVisibility(true);
			Car->SoftCar.bWornTires = false;
			Car->SoftCar.Throttle = 0.0;
			Car->SoftCar.Brake = 0.0;
			Car->SoftCar.SteerInput = 0.0;

			switch (InAct)
			{
			case 0: // ACT 1: Hero Beauty Orbit — Pristine BMW M3 GTS Fire Orange + Carbon Roof + Proving Ground
				WM->BarrierMode = EKineticBarrierMode::Rigid100;
				SetLighting(WM, EKineticLightingPreset::Day);
				WM->LoadScenario(EKineticScenario::CrashCompare);
				Car->ResetCar(FVector(0.0, 0.03, -8.0), 0.0, 0.0, false);
				break;

			case 1: // ACT 2: 90 km/h Rigid Barrier Bullet-Time Impact
				WM->BarrierMode = EKineticBarrierMode::Rigid100;
				SetLighting(WM, EKineticLightingPreset::Day);
				WM->LoadScenario(EKineticScenario::CrashCompare);
				Car->ResetCar(FVector(0.0, 0.03, 60.8), 0.0, 90.0, true);
				break;

			case 2: // ACT 3: Wreck 90 km/h Golden Sunset LookDev + [U] Hood-Off Cutaway
				SetLighting(WM, EKineticLightingPreset::Sunset);
				WM->LoadScenario(EKineticScenario::Showcase);
				WM->TriggerScenarioAction(2); // Wrak 90 km/h + SeedShowcaseCrashFX
				break;

			case 3: // ACT 4: 64.4 km/h 40% Offset UN R94 Deformable Honeycomb Barrier
				WM->BarrierMode = EKineticBarrierMode::Honeycomb40;
				SetLighting(WM, EKineticLightingPreset::Day);
				WM->LoadScenario(EKineticScenario::CrashCompare);
				Car->ResetCar(FVector(0.0, 0.03, 61.6), 0.0, 64.4, true);
				break;

			case 4: // ACT 5: 65 km/h Euro NCAP Steel Pole + 536-Beam X-Ray Skeleton Reveal
				SetLighting(WM, EKineticLightingPreset::Day);
				WM->LoadScenario(EKineticScenario::ProvingGround);
				Car->ResetCar(FVector(14.0, 0.03, 31.4), 0.0, 65.0, true);
				break;

			case 5: // ACT 6: 105 km/h Aquaplaning Spray & Thermal Brake Finale (Sunset)
				SetLighting(WM, EKineticLightingPreset::Sunset);
				WM->LoadScenario(EKineticScenario::Aquaplaning);
				Car->SoftCar.bWornTires = true;
				Car->ResetCar(FVector(0.0, 0.03, 16.5), 0.0, 105.0, true);
				break;
			}
			ApplyCamera(Car, 0.0);
		}

		double GetActTimeScale() const
		{
			switch (ActIndex)
			{
			case 0: return 1.0;
			case 1: return (ActFrame < 10) ? 0.30 : (ActFrame < 62 ? 0.13 : 0.34);
			case 2: return 1.0;
			case 3: return (ActFrame < 10) ? 0.30 : (ActFrame < 54 ? 0.15 : 0.35);
			case 4: return (ActFrame < 10) ? 0.30 : 0.17;
			case 5: return 0.65;
			default: return 1.0;
			}
		}

		void ApplyCamera(AKineticCarActor* Car, double Progress) const
		{
			const double E = EaseInOut(Progress);
			const FVector CarPos = Car->SoftCar.Basis.Pos;
			FVector3d CamSim(0, 1.5, -4);
			FVector3d TgtSim(0, 0.7, 0);
			float Fov = 42.f;

			switch (ActIndex)
			{
			case 0: // Full-car low hero sweep across kidney grille -> front-left 3/4 + volumetric sky
			{
				const double Ang = FMath::Lerp(-0.58, 0.78, E);
				const double Rad = FMath::Lerp(4.65, 5.25, E);
				CamSim = FVector3d(FMath::Sin(Ang) * Rad, FMath::Lerp(1.12, 1.55, E), -8.0 + FMath::Cos(Ang) * Rad);
				TgtSim = FVector3d(0.0, 0.75, -7.85);
				Fov = static_cast<float>(FMath::Lerp(40.0, 44.0, E));
				break;
			}
			case 1: // Euro NCAP high-speed front-left 3/4 crane watching 90 km/h rigid barrier crush
			{
				CamSim = FVector3d(FMath::Lerp(4.15, 3.25, E), FMath::Lerp(1.32, 1.68, E), FMath::Lerp(61.2, 63.6, E));
				TgtSim = FVector3d(0.0, 0.72, FMath::Clamp(CarPos.Z + 1.05, 62.0, 65.5));
				Fov = 42.f;
				break;
			}
			case 2: // Golden Hour LookDev orbit + [U] Hood-Off V8 / CoolingPack cutaway
			{
				CamSim = FVector3d(FMath::Lerp(3.75, 2.25, E), FMath::Lerp(1.48, 1.95, E), FMath::Lerp(2.85, 3.05, E));
				TgtSim = FVector3d(0.0, 0.70, 0.85);
				Fov = static_cast<float>(FMath::Lerp(42.0, 38.0, E));
				break;
			}
			case 3: // Open -X front-left corner camera looking right into 40% UN R94 Honeycomb cladding
			{
				CamSim = FVector3d(FMath::Lerp(-3.45, -2.65, E), FMath::Lerp(1.18, 1.55, E), FMath::Lerp(62.2, 64.4, E));
				TgtSim = FVector3d(0.32, 0.68, 65.35);
				Fov = 42.f;
				break;
			}
			case 4: // High crane sweeping around Euro NCAP Steel Pole + 536-Beam X-Ray reveal
			{
				CamSim = FVector3d(FMath::Lerp(17.8, 17.0, E), FMath::Lerp(1.90, 2.75, E), FMath::Lerp(32.2, 36.8, E));
				TgtSim = FVector3d(14.0, 0.78, 35.15);
				Fov = 44.f;
				break;
			}
			case 5: // Low wheel-level tracking dolly through Aquaplaning spray & thermal braking
			{
				CamSim = FVector3d(CarPos.X + FMath::Lerp(3.15, 2.75, E), FMath::Lerp(0.88, 1.15, E), CarPos.Z + FMath::Lerp(2.45, -2.35, E));
				TgtSim = FVector3d(CarPos.X, 0.65, CarPos.Z + 0.30);
				Fov = 46.f;
				break;
			}
			}

			const FVector CamUE = SimToUE(CamSim.X, CamSim.Y, CamSim.Z);
			const FVector TgtUE = SimToUE(TgtSim.X, TgtSim.Y, TgtSim.Z);
			Car->CameraBoom->TargetArmLength = 0.f;
			Car->CameraBoom->SetWorldLocation(CamUE);
			Car->CameraBoom->SetWorldRotation((TgtUE - CamUE).Rotation());
			Car->CameraComp->FieldOfView = Fov;
		}
	};

	static FKineticCinemaDirector GCinemaDirector;

	// Console commands for automated PIE verification & 1080p HD showcase recording
	static FAutoConsoleCommandWithWorldAndArgs CmdKineticTest(
		TEXT("Kinetic.Test"),
		TEXT("Run live KineticImpact test commands: wreck90, wreck50, crash90, honeycomb64, hood, cam_orbit, cam_side, cam_chase, cinema, cinema_record"),
		FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Args, UWorld* World)
		{
			AKineticCarActor* Car = FindActiveKineticCar(World);
			if (!Car || Args.Num() == 0) return;
			const FString Mode = Args[0].ToLower();
			if (Mode == TEXT("cinema_record"))
			{
				GCinemaDirector.Start(Car, true);
				return;
			}
			else if (Mode == TEXT("cinema"))
			{
				if (GCinemaDirector.bActive) GCinemaDirector.Stop(Car);
				else GCinemaDirector.Start(Car, false);
				return;
			}
			if (Mode == TEXT("wreck90") && Car->WorldManager)
			{
				Car->WorldManager->LoadScenario(EKineticScenario::Showcase);
				Car->WorldManager->TriggerScenarioAction(2); // Wrak 90 km/h
				Car->SetOrbitCameraView(148.f, -18.f, 540.f);
			}
			else if (Mode == TEXT("wreck50") && Car->WorldManager)
			{
				Car->WorldManager->LoadScenario(EKineticScenario::Showcase);
				Car->WorldManager->TriggerScenarioAction(1); // Wrak 50 km/h
				Car->SetOrbitCameraView(148.f, -18.f, 540.f);
			}
			else if (Mode == TEXT("crash90") && Car->WorldManager)
			{
				Car->WorldManager->BarrierMode = EKineticBarrierMode::Rigid100;
				Car->WorldManager->LoadScenario(EKineticScenario::CrashCompare);
				Car->WorldManager->TriggerScenarioAction(5); // 90 km/h live run
				Car->CameraMode = EKineticCameraMode::SideCrash;
			}
			else if (Mode == TEXT("honeycomb64") && Car->WorldManager)
			{
				Car->WorldManager->BarrierMode = EKineticBarrierMode::Honeycomb40;
				Car->WorldManager->LoadScenario(EKineticScenario::CrashCompare);
				Car->ResetCar(FVector(0.0, 0.03, 66.0 - 24.0), 0.0, 64.4, true);
				for (int32 F = 0; F < 105; ++F)
				{
					Car->SoftCar.Step(1.0 / 60.0, Car->WorldManager->PhysicsWorld);
					if (Car->SoftCar.ImpactEvents.Num() > 0)
					{
						for (const FImpactEvent& Ev : Car->SoftCar.ImpactEvents) Car->WorldManager->SpawnImpactVFX(Ev);
						Car->SoftCar.ImpactEvents.Reset();
					}
				}
				// Trigger an intense live spark & debris burst at the crushed nose for visual verification
				if (const FSoftNode* Nose = Car->SoftCar.FindNode(TEXT("f0_bl")))
				{
					FImpactEvent SparkEv;
					SparkEv.X = Nose->X; SparkEv.Y = Nose->Y + 0.15; SparkEv.Z = Nose->Z;
					SparkEv.Intensity = 1.0;
					SparkEv.Kind = TEXT("crash");
					Car->WorldManager->SpawnImpactVFX(SparkEv);
					Car->WorldManager->SpawnImpactVFX(SparkEv);
				}
				Car->SetOrbitCameraView(-132.f, -18.f, 580.f);
			}
			else if (Mode == TEXT("hood"))
			{
				Car->ToggleHoodRemoved();
			}
			else if (Mode == TEXT("cam_orbit"))
			{
				Car->SetOrbitCameraView(140.f, -15.f, 420.f);
			}
			else if (Mode == TEXT("cam_side"))
			{
				Car->CameraMode = EKineticCameraMode::SideCrash;
			}
			else if (Mode == TEXT("cam_chase"))
			{
				Car->CameraMode = EKineticCameraMode::Chase;
			}
		}));
}

AKineticCarActor::AKineticCarActor()
{
	PrimaryActorTick.bCanEverTick = true;
	PrimaryActorTick.TickGroup = TG_PrePhysics;
	AutoPossessPlayer = EAutoReceiveInput::Player0;

	RootScene = CreateDefaultSubobject<USceneComponent>(TEXT("RootScene"));
	SetRootComponent(RootScene);

	BodyMesh = CreateDefaultSubobject<UProceduralMeshComponent>(TEXT("BodyMesh"));
	BodyMesh->SetupAttachment(RootScene);
	BodyMesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	BodyMesh->bUseAsyncCooking = false;
	BodyMesh->SetCastShadow(true);

	EngineBayMesh = CreateDefaultSubobject<UProceduralMeshComponent>(TEXT("EngineBayMesh"));
	EngineBayMesh->SetupAttachment(RootScene);
	EngineBayMesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	EngineBayMesh->SetCastShadow(true);

	CoolingPackMesh = CreateDefaultSubobject<UProceduralMeshComponent>(TEXT("CoolingPackMesh"));
	CoolingPackMesh->SetupAttachment(RootScene);
	CoolingPackMesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	CoolingPackMesh->bUseAsyncCooking = false;
	CoolingPackMesh->SetCastShadow(true);

	SuspensionMesh = CreateDefaultSubobject<UProceduralMeshComponent>(TEXT("SuspensionMesh"));
	SuspensionMesh->SetupAttachment(RootScene);
	SuspensionMesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	SuspensionMesh->bUseAsyncCooking = false;
	SuspensionMesh->SetCastShadow(true);

	AirbagMesh = CreateDefaultSubobject<UProceduralMeshComponent>(TEXT("AirbagMesh"));
	AirbagMesh->SetupAttachment(RootScene);
	AirbagMesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	AirbagMesh->SetVisibility(false);

	ContactShadowMesh = CreateDefaultSubobject<UProceduralMeshComponent>(TEXT("ContactShadowMesh"));
	ContactShadowMesh->SetupAttachment(RootScene);
	ContactShadowMesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	ContactShadowMesh->SetCastShadow(false);

	for (int32 I = 0; I < 4; ++I)
	{
		UProceduralMeshComponent* WM = CreateDefaultSubobject<UProceduralMeshComponent>(*FString::Printf(TEXT("WheelMesh_%d"), I));
		WM->SetupAttachment(RootScene);
		WM->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		WM->bUseAsyncCooking = false;
		WM->SetCastShadow(true);
		WheelMeshes.Add(WM);

		UProceduralMeshComponent* CM = CreateDefaultSubobject<UProceduralMeshComponent>(*FString::Printf(TEXT("CaliperMesh_%d"), I));
		CM->SetupAttachment(RootScene);
		CM->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		CM->SetCastShadow(true);
		CaliperMeshes.Add(CM);
	}

	CameraBoom = CreateDefaultSubobject<USpringArmComponent>(TEXT("CameraBoom"));
	CameraBoom->SetupAttachment(RootScene);
	CameraBoom->TargetArmLength = 520.f;
	CameraBoom->bDoCollisionTest = false;
	CameraBoom->bEnableCameraLag = false;

	CameraComp = CreateDefaultSubobject<UCameraComponent>(TEXT("CameraComp"));
	CameraComp->SetupAttachment(CameraBoom, USpringArmComponent::SocketName);
	CameraComp->FieldOfView = 56.f;

	HeadlightLeft = CreateDefaultSubobject<USpotLightComponent>(TEXT("HeadlightLeft"));
	HeadlightLeft->SetupAttachment(RootScene);
	HeadlightLeft->Intensity = 45000.f;
	HeadlightLeft->LightColor = FColor(235, 245, 255);
	HeadlightLeft->AttenuationRadius = 6000.f;
	HeadlightLeft->OuterConeAngle = 36.f;
	HeadlightLeft->InnerConeAngle = 16.f;

	HeadlightRight = CreateDefaultSubobject<USpotLightComponent>(TEXT("HeadlightRight"));
	HeadlightRight->SetupAttachment(RootScene);
	HeadlightRight->Intensity = 45000.f;
	HeadlightRight->LightColor = FColor(235, 245, 255);
	HeadlightRight->AttenuationRadius = 6000.f;
	HeadlightRight->OuterConeAngle = 36.f;
	HeadlightRight->InnerConeAngle = 16.f;

	SoundComp = CreateDefaultSubobject<UKineticAudioComponent>(TEXT("SoundComp"));
	SoundComp->SetupAttachment(RootScene);
}

void AKineticCarActor::BeginPlay()
{
	Super::BeginPlay();

	SetActorLocationAndRotation(FVector::ZeroVector, FRotator::ZeroRotator);
	BodyMesh->SetUsingAbsoluteLocation(true);
	BodyMesh->SetUsingAbsoluteRotation(true);
	BodyMesh->SetWorldLocationAndRotation(FVector::ZeroVector, FRotator::ZeroRotator);

	CoolingPackMesh->SetUsingAbsoluteLocation(true);
	CoolingPackMesh->SetUsingAbsoluteRotation(true);
	CoolingPackMesh->SetWorldLocationAndRotation(FVector::ZeroVector, FRotator::ZeroRotator);

	SuspensionMesh->SetUsingAbsoluteLocation(true);
	SuspensionMesh->SetUsingAbsoluteRotation(true);
	SuspensionMesh->SetWorldLocationAndRotation(FVector::ZeroVector, FRotator::ZeroRotator);

	for (TActorIterator<AKineticWorldActor> It(GetWorld()); It; ++It)
	{
		WorldManager = *It;
		break;
	}
	if (!WorldManager)
	{
		WorldManager = GetWorld()->SpawnActor<AKineticWorldActor>(AKineticWorldActor::StaticClass(), FTransform::Identity);
	}
	if (WorldManager)
	{
		WorldManager->RegisteredCar = this;
	}

	InitMaterials();
	TryAutoDiscoverImportedCarMeshes();
	RebuildCarVisuals();

	if (WorldManager)
	{
		WorldManager->LoadScenario(EKineticScenario::CrashCompare);
	}
	else
	{
		ResetCar(FVector(0.0, 0.03, -8.0), 0.0, 0.0, false);
	}
}

void AKineticCarActor::InitMaterials()
{
	UMaterialInterface* PaintMaster   = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Materials/M_CarPaint_Master.M_CarPaint_Master"));
	UMaterialInterface* GlassMaster   = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Materials/M_CarGlass_Master.M_CarGlass_Master"));
	UMaterialInterface* CarbonMaster  = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Materials/M_CarbonFiber_Master.M_CarbonFiber_Master"));
	UMaterialInterface* TireMaster    = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Materials/M_Tire_Master.M_Tire_Master"));
	UMaterialInterface* RotorMaster   = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Materials/M_BrakeRotor_Master.M_BrakeRotor_Master"));
	UMaterialInterface* CaliperMaster = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Materials/M_Caliper_Master.M_Caliper_Master"));
	UMaterialInterface* TwoSidedMat   = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Materials/M_Honeycomb_Master.M_Honeycomb_Master"));
	UMaterialInterface* FallbackMat   = LoadObject<UMaterialInterface>(nullptr, TEXT("/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial"));

	UMaterialInterface* PaintBase = PaintMaterialOverride ? PaintMaterialOverride.Get() : (PaintMaster ? PaintMaster : FallbackMat);
	UMaterialInterface* GlassBase = GlassMaterialOverride ? GlassMaterialOverride.Get() : (GlassMaster ? GlassMaster : FallbackMat);
	UMaterialInterface* TrimBase = DarkTrimMaterialOverride ? DarkTrimMaterialOverride.Get() : FallbackMat;
	UMaterialInterface* ShellBase = TwoSidedMat ? TwoSidedMat : TrimBase;

	auto MakeMID = [this](UMaterialInterface* Base, const FLinearColor& Col) -> UMaterialInstanceDynamic*
	{
		if (!Base) return nullptr;
		UMaterialInstanceDynamic* MID = UMaterialInstanceDynamic::Create(Base, this);
		if (MID)
		{
			MID->SetVectorParameterValue(TEXT("Color"), Col);
			MID->SetVectorParameterValue(TEXT("BaseColor"), Col);
		}
		return MID;
	};

	// BMW M3 E92 GTS Fire Orange ClearCoat + Flake Normal + Stage 7 Creases
	PaintMID = MakeMID(PaintBase, FLinearColor(0.95f, 0.20f, 0.015f, 1.0f));
	GlassMID = MakeMID(GlassBase, FLinearColor(0.05f, 0.08f, 0.13f, 0.45f));
	RearGlassMID = MakeMID(GlassBase, FLinearColor(0.04f, 0.07f, 0.11f, 0.50f));
	SideGlassMID = MakeMID(GlassBase, FLinearColor(0.05f, 0.09f, 0.13f, 0.42f));
	if (GlassMID) GlassMID->SetScalarParameterValue(TEXT("Fracture"), 0.0f);
	if (RearGlassMID) RearGlassMID->SetScalarParameterValue(TEXT("Fracture"), 0.0f);

	CarbonFiberMID = MakeMID(CarbonMaster ? CarbonMaster : TrimBase, FLinearColor(0.12f, 0.13f, 0.15f, 1.0f));
	TrimMID        = MakeMID(TrimBase, FLinearColor(0.055f, 0.06f, 0.07f, 1.0f));
	TireMID        = MakeMID(TireMaster ? TireMaster : TrimBase, FLinearColor(0.05f, 0.052f, 0.058f, 1.0f));
	EngineMID      = MakeMID(TrimBase, FLinearColor(0.32f, 0.34f, 0.38f, 1.0f));
	AirbagMID      = MakeMID(TrimBase, FLinearColor(0.76f, 0.76f, 0.72f, 1.0f));
	// Two-sided PanelShell materials so 100% of cut-metal thickness sidewalls render cleanly!
	InnerPrimerMID = MakeMID(ShellBase, FLinearColor(0.24f, 0.19f, 0.18f, 1.0f));
	CutMetalMID    = MakeMID(ShellBase, FLinearColor(0.60f, 0.62f, 0.65f, 1.0f));
	PolymerMID     = MakeMID(ShellBase, FLinearColor(0.11f, 0.115f, 0.125f, 1.0f));
	CaliperMID     = MakeMID(CaliperMaster ? CaliperMaster : TrimBase, FLinearColor(0.85f, 0.06f, 0.04f, 1.0f));
	RadiatorMID    = MakeMID(TrimBase, FLinearColor(0.62f, 0.65f, 0.70f, 1.0f));
	ExhaustMID     = MakeMID(TrimBase, FLinearColor(0.66f, 0.62f, 0.57f, 1.0f));
	BrakeLightMID  = MakeMID(TrimBase, FLinearColor(0.78f, 0.04f, 0.03f, 1.0f));

	RotorMIDs.Reset();
	for (int32 W = 0; W < 4; ++W)
	{
		UMaterialInstanceDynamic* RM = MakeMID(RotorMaster ? RotorMaster : EngineMID.Get(), FLinearColor(0.72f, 0.74f, 0.78f, 1.0f));
		if (RM) RM->SetScalarParameterValue(TEXT("BrakeHeat"), 0.0f);
		RotorMIDs.Add(RM);
	}
}

void AKineticCarActor::InitCageNodesAndReference()
{
	CageNodeIndices.Reset();
	for (const FSoftNode& N : SoftCar.Nodes)
	{
		if (N.PartId == EPartId::Chassis)
		{
			CageNodeIndices.Add(N.Index);
		}
	}

	const FSoftNode* C0L = SoftCar.FindNode(TEXT("c0_bl"));
	const FSoftNode* C0R = SoftCar.FindNode(TEXT("c0_br"));
	const FSoftNode* C1L = SoftCar.FindNode(TEXT("c1_bl"));
	const FSoftNode* C1R = SoftCar.FindNode(TEXT("c1_br"));
	if (C0L && C0R && C1L && C1R)
	{
		RefOriginSim = FVector3d(
			(C0L->Lx + C0R->Lx + C1L->Lx + C1R->Lx) * 0.25,
			(C0L->Ly + C0R->Ly + C1L->Ly + C1R->Ly) * 0.25,
			(C0L->Lz + C0R->Lz + C1L->Lz + C1R->Lz) * 0.25);
	}
	else
	{
		RefOriginSim = FVector3d(0.0, 0.28, 0.13);
	}

	const int32 CLen = CageNodeIndices.Num();
	CageDispSim.SetNumZeroed(CLen);
	CageDmg.SetNumZeroed(CLen);
	CageScrape.SetNumZeroed(CLen);
}

void AKineticCarActor::TryAutoDiscoverImportedCarMeshes()
{
	if (ImportedCarMeshes.Num() > 0) return;

	FAssetRegistryModule& ARM = FModuleManager::LoadModuleChecked<FAssetRegistryModule>(TEXT("AssetRegistry"));
	TArray<FAssetData> Assets;
	ARM.Get().GetAssetsByPath(FName(TEXT("/Game/Vehicles/BMW_M3")), Assets, true);
	for (const FAssetData& Data : Assets)
	{
		if (Data.AssetClassPath == UStaticMesh::StaticClass()->GetClassPathName())
		{
			if (UStaticMesh* SM = Cast<UStaticMesh>(Data.GetAsset()))
			{
				ImportedCarMeshes.Add(SM);
			}
		}
	}
}

int32 AKineticCarActor::RegisterSkinnedEntry(
	const FTriBucket& RawBucket,
	UMaterialInterface* Mat,
	const FString& EntryName,
	EPartId PartId,
	bool bIsGlass,
	bool bIsPaint,
	double SubdivEdgeLen,
	int32 SubdivPasses)
{
	if (RawBucket.IsEmpty()) return -1;

	FTriBucket Bucket = RawBucket;
	if (SubdivEdgeLen > 0.0 && SubdivPasses > 0)
	{
		SubdivideLongTriangles(Bucket, SubdivEdgeLen, SubdivPasses);
	}

	FWeldedMesh Welded = WeldVertices(Bucket, 1e-6);
	if (Welded.Pos.Num() == 0 || Welded.Indices.Num() == 0) return -1;

	FSkinnedBodyEntry Entry;
	Entry.Name = EntryName;
	Entry.FrontSectionIdx = NextBodySectionIdx++;
	Entry.PartId = PartId;
	Entry.bIsGlass = bIsGlass;
	Entry.bIsPaint = bIsPaint;
	Entry.BuckleAmp = bIsGlass ? 0.004 : 0.016;
	Entry.Material = Mat;

	InitSkinnedEntry(Entry, Welded, SoftCar, CageNodeIndices, RefOriginSim);

	TArray<int32> UETris;
	BuildUETrianglesFromSimIndices(Entry.BaseIndices, UETris);
	TArray<FProcMeshTangent> EmptyTan;
	BodyMesh->CreateMeshSection_LinearColor(
		Entry.FrontSectionIdx, Entry.OutPosUE, UETris, Entry.OutNormUE, Entry.BaseUVs, Entry.OutColors, EmptyTan, false);
	if (Mat) BodyMesh->SetMaterial(Entry.FrontSectionIdx, Mat);

	return SkinnedEntries.Add(MoveTemp(Entry));
}

void AKineticCarActor::RebuildCarVisuals()
{
	BodyMesh->ClearAllMeshSections();
	SkinnedEntries.Reset();
	NextBodySectionIdx = 0;
	LampCoverEntryIdx = -1;
	for (int32 I = 0; I < 4; ++I) WheelStates[I] = FWheelVisualState();
	HeadlampStates[0] = FHeadlampState();
	HeadlampStates[1] = FHeadlampState();

	InitCageNodesAndReference();

	if (!BuildFromImportedMeshes())
	{
		BuildProceduralE92Fallback();
	}

	BuildUndercarriageDetails();
	BuildWheelMeshes();
	BuildEngineBayMesh();
	CoolingPack.Build(CoolingPackMesh, RadiatorMID, PolymerMID, CutMetalMID, TireMID);
	BuildAirbagMesh();
	BuildContactShadowMesh();

	UpdateMechanicalVisuals();
	UpdateSuspensionVisuals();
	UpdateDeformableBody(0.016f);
	UpdateWheelsAndMechanics(0.016f);
	UpdateAirbagsAndLights();
}

bool AKineticCarActor::BuildFromImportedMeshes()
{
	if (ImportedCarMeshes.Num() == 0) return false;

	FBox CombinedBounds(ForceInit);
	TArray<UStaticMesh*> ValidMeshes;
	for (UStaticMesh* SM : ImportedCarMeshes)
	{
		if (!SM || !SM->GetRenderData() || SM->GetRenderData()->LODResources.Num() == 0) continue;
		if (!SM->bAllowCPUAccess) continue;
		const FStaticMeshLODResources& LOD = SM->GetRenderData()->LODResources[0];
		if (LOD.VertexBuffers.PositionVertexBuffer.GetNumVertices() == 0) continue;
		ValidMeshes.Add(SM);
		CombinedBounds += SM->GetBoundingBox();
	}
	if (ValidMeshes.Num() == 0 || !CombinedBounds.IsValid) return false;

	const FVector Size = CombinedBounds.GetSize();
	const FVector Center = CombinedBounds.GetCenter();
	const bool bRawGltfLayout = (Size.Z > Size.X * 1.4 && Size.Z > Size.Y * 1.4);
	const bool bLengthAlongX = !bRawGltfLayout && (Size.X >= Size.Y);

	// Exact millimeter 1:1 alignment matching CarVisuals.js (RAW_CX=20.925, RAW_CY=16.575, RAW_SCALE=0.2695)
	// scene.gltf node 3 applies scale 0.26180803775787354 -> 26.180803775787354 UE cm per raw unit!
	constexpr double GltfCmPerRaw = 26.180803775787354;
	const bool bIsExactSketchfabScale = bLengthAlongX && FMath::Abs(Size.X - 448.68) < 15.0;
	constexpr double ExactScale   = 0.2695 / GltfCmPerRaw;
	constexpr double AxleMidX_UE  = 16.575 * GltfCmPerRaw; // 433.946823 cm (eliminates +10.15 cm forward shift!)
	constexpr double CenterY_UE   = 20.925 * GltfCmPerRaw; // 547.833319 cm
	const double FallbackScale = 4.6186 / FMath::Max(1.0, bLengthAlongX ? Size.X : Size.Y);

	auto ConvertVertex = [&](const FVector3f& P, const FVector3f& N, FVector3d& OutSimP, FVector3d& OutSimN)
	{
		if (bRawGltfLayout)
		{
			const double Rx = static_cast<double>(P.X) * 0.01;
			const double Ry = static_cast<double>(P.Z) * 0.01;
			const double Rz = -static_cast<double>(P.Y) * 0.01;
			OutSimP.X = (Rx - 20.925) * 0.2695;
			OutSimP.Y = Rz * 0.2695;
			OutSimP.Z = (16.575 - Ry) * 0.2695;
			OutSimN = FVector3d(N.X, -N.Y, -N.Z).GetSafeNormal();
		}
		else if (bIsExactSketchfabScale)
		{
			// Exact 1:1 Sketchfab BMW M3 alignment: wheel hubs land at Z = ±1.370 m, ground at Y = 0.000 m!
			OutSimP.Z = (AxleMidX_UE - static_cast<double>(P.X)) * ExactScale;
			OutSimP.X = (static_cast<double>(P.Y) - CenterY_UE) * ExactScale;
			OutSimP.Y = (static_cast<double>(P.Z) - CombinedBounds.Min.Z) * ExactScale;
			OutSimN = FVector3d(N.Y, N.Z, -N.X).GetSafeNormal();
		}
		else if (bLengthAlongX)
		{
			OutSimP.Z = -(static_cast<double>(P.X) - Center.X) * FallbackScale;
			OutSimP.X =  (static_cast<double>(P.Y) - Center.Y) * FallbackScale;
			OutSimP.Y =  (static_cast<double>(P.Z) - CombinedBounds.Min.Z) * FallbackScale;
			OutSimN = FVector3d(N.Y, N.Z, -N.X).GetSafeNormal();
		}
		else
		{
			OutSimP.Z = (static_cast<double>(P.Y) - Center.Y) * FallbackScale;
			OutSimP.X = (static_cast<double>(P.X) - Center.X) * FallbackScale;
			OutSimP.Y = (static_cast<double>(P.Z) - CombinedBounds.Min.Z) * FallbackScale;
			OutSimN = FVector3d(N.X, N.Z, N.Y).GetSafeNormal();
		}
	};

	// Push a triangle ensuring strict CCW outward winding in SIM space via normal dot-check
	auto PushSimTri = [](FTriBucket& B, FVector3d P[3], FVector3d N[3], FVector2d UV[3])
	{
		const FVector3d Fn = FVector3d::CrossProduct(P[1] - P[0], P[2] - P[0]);
		const FVector3d AvgN = N[0] + N[1] + N[2];
		if (AvgN.SizeSquared() > 1e-8 && FVector3d::DotProduct(Fn, AvgN) < 0.0)
		{
			Swap(P[1], P[2]); Swap(N[1], N[2]); Swap(UV[1], UV[2]);
		}
		for (int32 K = 0; K < 3; ++K)
		{
			B.Pos.Add(P[K]);
			B.Norm.Add(N[K]);
			B.UV.Add(UV[K]);
		}
	};

	const FVector3d WheelCenters[4] = {
		FVector3d( 0.79, 0.34,  1.37),
		FVector3d(-0.79, 0.34,  1.37),
		FVector3d( 0.79, 0.34, -1.37),
		FVector3d(-0.79, 0.34, -1.37)
	};
	FTriBucket RimBuckets[4];
	FTriBucket RotorBuckets[4];

	for (UStaticMesh* SM : ValidMeshes)
	{
		const FStaticMeshLODResources& LOD = SM->GetRenderData()->LODResources[0];
		const FPositionVertexBuffer& PosBuf = LOD.VertexBuffers.PositionVertexBuffer;
		const FStaticMeshVertexBuffer& VertBuf = LOD.VertexBuffers.StaticMeshVertexBuffer;
		FIndexArrayView Indices = LOD.IndexBuffer.GetArrayView();
		const uint32 NumVerts = PosBuf.GetNumVertices();

		// Pre-transform all vertices in this static mesh to SIM meters for Union-Find ClassifyPanels
		TArray<FVector3d> LocalPosSim;
		TArray<FVector3d> LocalNormSim;
		TArray<FVector2d> LocalUV;
		LocalPosSim.SetNumUninitialized(NumVerts);
		LocalNormSim.SetNumUninitialized(NumVerts);
		LocalUV.SetNumUninitialized(NumVerts);
		const bool bHasUV = VertBuf.GetNumTexCoords() > 0;
		for (uint32 V = 0; V < NumVerts; ++V)
		{
			ConvertVertex(PosBuf.VertexPosition(V), VertBuf.VertexTangentZ(V), LocalPosSim[V], LocalNormSim[V]);
			LocalUV[V] = bHasUV ? FVector2d(VertBuf.GetVertexUV(V, 0).X, VertBuf.GetVertexUV(V, 0).Y) : FVector2d::ZeroVector;
		}

		for (const FStaticMeshSection& MeshSec : LOD.Sections)
		{
			if (MeshSec.NumTriangles == 0) continue;
			UMaterialInterface* SrcMat = SM->GetMaterial(MeshSec.MaterialIndex);
			const FString MatName = SrcMat ? SrcMat->GetName() : FString();
			const FString Lower = MatName.ToLower();

			// Filter out Sketchfab artifacts & static glTF tires (replaced by BuildProfiledTire 25-pt lathe!)
			if (Lower.Contains(TEXT("remap0021"))
				|| Lower.Contains(TEXT("chassis008"))
				|| Lower.Contains(TEXT("tread11")))
			{
				continue;
			}

			// 1. Split forged BMW rims & brake rotors into 4 dynamic wheel hubs (WheelDetail.js DentRim!)
			if (Lower.Contains(TEXT("wheel11")) || Lower.Contains(TEXT("rotor11")))
			{
				const bool bIsRotor = Lower.Contains(TEXT("rotor11"));
				for (uint32 T = 0; T < MeshSec.NumTriangles; ++T)
				{
					const uint32 I0 = Indices[MeshSec.FirstIndex + T * 3 + 0];
					const uint32 I1 = Indices[MeshSec.FirstIndex + T * 3 + 1];
					const uint32 I2 = Indices[MeshSec.FirstIndex + T * 3 + 2];
					const double Cx = (LocalPosSim[I0].X + LocalPosSim[I1].X + LocalPosSim[I2].X) / 3.0;
					const double Cz = (LocalPosSim[I0].Z + LocalPosSim[I1].Z + LocalPosSim[I2].Z) / 3.0;
					const int32 WIdx = (Cz >= 0.0 ? 0 : 2) + (Cx >= 0.0 ? 0 : 1);
					const FVector3d& Hub = WheelCenters[WIdx];
					FVector3d P[3] = { LocalPosSim[I0] - Hub, LocalPosSim[I1] - Hub, LocalPosSim[I2] - Hub };
					FVector3d N[3] = { LocalNormSim[I0], LocalNormSim[I1], LocalNormSim[I2] };
					FVector2d UV[3] = { LocalUV[I0], LocalUV[I1], LocalUV[I2] };
					PushSimTri(bIsRotor ? RotorBuckets[WIdx] : RimBuckets[WIdx], P, N, UV);
				}
				continue;
			}

			// 2. Zone-separated glass (lenses, windshield, rearGlass, sideL, sideR) matching CarVisuals.js
			if (Lower.Contains(TEXT("chassis0111")) || Lower.Contains(TEXT("glass")) || Lower.Contains(TEXT("window")))
			{
				FTriBucket Lenses, Windshield, RearGlass, SideL, SideR;
				for (uint32 T = 0; T < MeshSec.NumTriangles; ++T)
				{
					const uint32 I0 = Indices[MeshSec.FirstIndex + T * 3 + 0];
					const uint32 I1 = Indices[MeshSec.FirstIndex + T * 3 + 1];
					const uint32 I2 = Indices[MeshSec.FirstIndex + T * 3 + 2];
					const double Cx = (LocalPosSim[I0].X + LocalPosSim[I1].X + LocalPosSim[I2].X) / 3.0;
					const double Cz = (LocalPosSim[I0].Z + LocalPosSim[I1].Z + LocalPosSim[I2].Z) / 3.0;
					FVector3d P[3] = { LocalPosSim[I0], LocalPosSim[I1], LocalPosSim[I2] };
					FVector3d N[3] = { LocalNormSim[I0], LocalNormSim[I1], LocalNormSim[I2] };
					FVector2d UV[3] = { LocalUV[I0], LocalUV[I1], LocalUV[I2] };

					if (Cz > 1.5) PushSimTri(Lenses, P, N, UV);
					else if (FMath::Abs(Cx) > 0.56 && Cz < 0.72 && Cz > -1.25) PushSimTri(Cx > 0.0 ? SideL : SideR, P, N, UV);
					else if (Cz < -0.35) PushSimTri(RearGlass, P, N, UV);
					else PushSimTri(Windshield, P, N, UV);
				}

				const int32 LensIdx = RegisterSkinnedEntry(Lenses, SideGlassMID, MatName + TEXT("_lenses"), EPartId::Chassis, true, false, 0.135, 3);
				if (LensIdx >= 0)
				{
					SkinnedEntries[LensIdx].bIsLampCover = true;
					LampCoverEntryIdx = LensIdx;
					BindHeadlampCovers(HeadlampStates, SkinnedEntries[LensIdx].RestPos);
				}
				const int32 WsIdx = RegisterSkinnedEntry(Windshield, GlassMID, MatName + TEXT("_windshield"), EPartId::Chassis, true, false, 0.135, 3);
				if (WsIdx >= 0) SkinnedEntries[WsIdx].bIsWindshield = true;

				const int32 RgIdx = RegisterSkinnedEntry(RearGlass, RearGlassMID, MatName + TEXT("_rearGlass"), EPartId::Chassis, true, false, 0.135, 3);
				if (RgIdx >= 0) SkinnedEntries[RgIdx].bIsRearGlass = true;

				const int32 SLIdx = RegisterSkinnedEntry(SideL, SideGlassMID, MatName + TEXT("_sideL"), EPartId::Chassis, true, false, 0.135, 3);
				if (SLIdx >= 0) SkinnedEntries[SLIdx].bIsSideGlassLeft = true;

				const int32 SRIdx = RegisterSkinnedEntry(SideR, SideGlassMID, MatName + TEXT("_sideR"), EPartId::Chassis, true, false, 0.135, 3);
				if (SRIdx >= 0) SkinnedEntries[SRIdx].bIsSideGlassRight = true;
				continue;
			}

			// 3. Split lights (front projector inner bowl vs rear LCI LED taillights)
			if (Lower.Contains(TEXT("light0021")))
			{
				FTriBucket FrontInner, RearLci;
				for (uint32 T = 0; T < MeshSec.NumTriangles; ++T)
				{
					const uint32 I0 = Indices[MeshSec.FirstIndex + T * 3 + 0];
					const uint32 I1 = Indices[MeshSec.FirstIndex + T * 3 + 1];
					const uint32 I2 = Indices[MeshSec.FirstIndex + T * 3 + 2];
					const double Cz = (LocalPosSim[I0].Z + LocalPosSim[I1].Z + LocalPosSim[I2].Z) / 3.0;
					FVector3d P[3] = { LocalPosSim[I0], LocalPosSim[I1], LocalPosSim[I2] };
					FVector3d N[3] = { LocalNormSim[I0], LocalNormSim[I1], LocalNormSim[I2] };
					FVector2d UV[3] = { LocalUV[I0], LocalUV[I1], LocalUV[I2] };
					PushSimTri(Cz >= 0.0 ? FrontInner : RearLci, P, N, UV);
				}
				RegisterSkinnedEntry(FrontInner, TrimMID, MatName + TEXT("_frontInner"), EPartId::Chassis, false, false, 0.14, 2);
				RegisterSkinnedEntry(RearLci, BrakeLightMID, MatName + TEXT("_rearLci"), EPartId::Chassis, false, false, 0.14, 2);
				continue;
			}

			// 4. Exterior & Interior Body Meshes: Exact CarVisuals.js classification & bumper plane-cutting!
			const bool bIsExteriorPaint = Lower.Contains(TEXT("extl21"));
			const bool bIsCarbonTrim    = Lower.Contains(TEXT("chassis0101")) || Lower.Contains(TEXT("misc"));
			const bool bIsExteriorBody  = bIsExteriorPaint || Lower.Contains(TEXT("misc")) || Lower.Contains(TEXT("badges001")) || Lower.Contains(TEXT("badges002"));
			const bool bIsInnerTrim     = Lower.Contains(TEXT("chassis1")) || Lower.Contains(TEXT("cab"));
			const bool bIsRearLight     = Lower.Contains(TEXT("light0011")) || Lower.Contains(TEXT("light1"));

			UMaterialInterface* UseMat = bIsExteriorPaint ? PaintMID.Get()
				: (bIsRearLight ? BrakeLightMID.Get()
				: (bIsCarbonTrim ? CarbonFiberMID.Get()
				: (SrcMat ? SrcMat : TrimMID.Get())));

			TArray<uint32> SecIndices;
			SecIndices.SetNumUninitialized(MeshSec.NumTriangles * 3);
			for (uint32 K = 0; K < MeshSec.NumTriangles * 3; ++K)
			{
				SecIndices[K] = Indices[MeshSec.FirstIndex + K];
			}

			TArray<EClassifiedPanel> FacePanels;
			ClassifyPanels(LocalPosSim, SecIndices, Lower, FacePanels);

			FTriBucket BucketChassis, BucketHood, BucketDoorFL, BucketDoorFR, BucketExhaust;
			for (uint32 T = 0; T < MeshSec.NumTriangles; ++T)
			{
				const EClassifiedPanel Panel = FacePanels[T];
				if (Panel == EClassifiedPanel::Seat) continue;
				if (bIsInnerTrim && Panel == EClassifiedPanel::Hood) continue;

				const uint32 I0 = SecIndices[T * 3 + 0];
				const uint32 I1 = SecIndices[T * 3 + 1];
				const uint32 I2 = SecIndices[T * 3 + 2];
				FVector3d P[3] = { LocalPosSim[I0], LocalPosSim[I1], LocalPosSim[I2] };
				FVector3d N[3] = { LocalNormSim[I0], LocalNormSim[I1], LocalNormSim[I2] };
				FVector2d UV[3] = { LocalUV[I0], LocalUV[I1], LocalUV[I2] };

				const double Cx = (P[0].X + P[1].X + P[2].X) / 3.0;
				const double Cy = (P[0].Y + P[1].Y + P[2].Y) / 3.0;
				const double Cz = (P[0].Z + P[1].Z + P[2].Z) / 3.0;

				// Strip flat 2D under-hood engine sticker from inner trim + misc003 (CarVisuals.js!)
				if ((bIsInnerTrim || Lower.Contains(TEXT("misc003"))) && Cz > 0.72 && Cz < 1.88 && FMath::Abs(Cx) < 0.60 && Cy > 0.40 && Cy < 0.89)
				{
					continue;
				}

				// Separate 4 stainless exhaust tips from ExtL21Mtl
				if (bIsExteriorPaint && FMath::Abs(Cx) >= 0.203 && FMath::Abs(Cx) <= 0.365
					&& Cy >= 0.270 && Cy <= 0.349 && Cz >= -2.390 && Cz <= -2.206)
				{
					PushSimTri(BucketExhaust, P, N, UV);
					continue;
				}

				// Inset ONLY inner door cards (bIsInnerTrim!) — never crush exterior misc003 rocker trim!
				if (bIsInnerTrim && Panel == EClassifiedPanel::None)
				{
					for (int32 K = 0; K < 3; ++K)
					{
						if (P[K].Z > -0.45 && P[K].Z < 0.65 && P[K].Y > 0.28 && P[K].Y < 0.96)
						{
							if (P[K].X > 0.695) P[K].X = FMath::Min(P[K].X - 0.085, 0.695);
							else if (P[K].X < -0.695) P[K].X = -FMath::Min(-P[K].X - 0.085, 0.695);
						}
					}
				}

				if (Panel == EClassifiedPanel::Hood) PushSimTri(BucketHood, P, N, UV);
				else if (Panel == EClassifiedPanel::DoorFL) PushSimTri(BucketDoorFL, P, N, UV);
				else if (Panel == EClassifiedPanel::DoorFR) PushSimTri(BucketDoorFR, P, N, UV);
				else PushSimTri(BucketChassis, P, N, UV);
			}

			// Exact 6-plane clipping of Front & Rear Bumpers for ALL exterior body & trim (grilles/splitter/diffuser move with bumpers!)
			FTriBucket BucketFrontBumper, BucketRearBumper, RemainingAfterFront, RemainingChassis;
			if (bIsExteriorBody && !BucketChassis.IsEmpty())
			{
				ExtractCleanBoxRegion(BucketChassis, -1.05, 1.05, -0.10, 0.62, 1.76, 2.50, BucketFrontBumper, RemainingAfterFront);
				ExtractCleanBoxRegion(RemainingAfterFront, -1.05, 1.05, -0.10, 0.66, -2.55, -1.96, BucketRearBumper, RemainingChassis);
			}
			else
			{
				RemainingChassis = MoveTemp(BucketChassis);
			}

			// Register each panel with its exact Stage 7 subdivision density (subdivide.js / CarVisuals.js)
			RegisterSkinnedEntry(RemainingChassis,  UseMat,     MatName + TEXT("_chassis"),     EPartId::Chassis,     false, bIsExteriorPaint, 0.14, 3);
			RegisterSkinnedEntry(BucketHood,        UseMat,     MatName + TEXT("_hood"),        EPartId::Hood,        false, bIsExteriorPaint, 0.046, 3);
			RegisterSkinnedEntry(BucketFrontBumper, UseMat,     MatName + TEXT("_frontBumper"), EPartId::FrontBumper, false, bIsExteriorPaint, 0.055, 3);
			RegisterSkinnedEntry(BucketRearBumper,  UseMat,     MatName + TEXT("_rearBumper"),  EPartId::RearBumper,  false, bIsExteriorPaint, 0.14, 3);
			RegisterSkinnedEntry(BucketDoorFL,      UseMat,     MatName + TEXT("_doorFL"),      EPartId::DoorFL,      false, bIsExteriorPaint, 0.14, 3);
			RegisterSkinnedEntry(BucketDoorFR,      UseMat,     MatName + TEXT("_doorFR"),      EPartId::DoorFR,      false, bIsExteriorPaint, 0.14, 3);
			RegisterSkinnedEntry(BucketExhaust,     ExhaustMID, MatName + TEXT("_exhaust"),     EPartId::Chassis,     false, false, 0.0, 0);
		}
	}

	// Upload imported forged BMW rims & brake rotors into WheelStates[0..3]
	TArray<FProcMeshTangent> EmptyTan;
	for (int32 W = 0; W < 4; ++W)
	{
		if (!RimBuckets[W].IsEmpty())
		{
			FWeldedMesh WeldedRim = WeldVertices(RimBuckets[W], 1e-6);
			FWheelVisualState& WS = WheelStates[W];
			WS.bHasImportedRim = true;
			WS.RimRestPosSim = MoveTemp(WeldedRim.Pos);
			WS.RimRestNormSim = MoveTemp(WeldedRim.Norm);
			BuildUETrianglesFromSimIndices(WeldedRim.Indices, WS.RimIndicesUE);
			const int32 N = WS.RimRestPosSim.Num();
			WS.RimUVs.SetNumUninitialized(N);
			WS.RimOutPosUE.SetNumUninitialized(N);
			WS.RimOutNormUE.SetNumUninitialized(N);
			WS.RimColors.Init(FLinearColor(0.16f, 0.17f, 0.19f, 1.f), N);
			for (int32 I = 0; I < N; ++I)
			{
				WS.RimUVs[I] = FVector2D(WeldedRim.UV[I].X, WeldedRim.UV[I].Y);
				WS.RimOutPosUE[I] = SimToUE(WS.RimRestPosSim[I].X, WS.RimRestPosSim[I].Y, WS.RimRestPosSim[I].Z);
				WS.RimOutNormUE[I] = SimDirToUE(WS.RimRestNormSim[I].X, WS.RimRestNormSim[I].Y, WS.RimRestNormSim[I].Z).GetSafeNormal();
			}
		}
		if (!RotorBuckets[W].IsEmpty())
		{
			FWeldedMesh WeldedRotor = WeldVertices(RotorBuckets[W], 1e-6);
			WheelStates[W].bHasImportedRotor = true;
			TArray<int32> UETri;
			BuildUETrianglesFromSimIndices(WeldedRotor.Indices, UETri);
			const int32 N = WeldedRotor.Pos.Num();
			TArray<FVector> VUE, NUE;
			TArray<FVector2D> UV;
			TArray<FLinearColor> Cols;
			VUE.SetNumUninitialized(N); NUE.SetNumUninitialized(N); UV.SetNumUninitialized(N);
			Cols.Init(FLinearColor(0.68f, 0.70f, 0.74f, 1.f), N);
			for (int32 I = 0; I < N; ++I)
			{
				VUE[I] = SimToUE(WeldedRotor.Pos[I].X, WeldedRotor.Pos[I].Y, WeldedRotor.Pos[I].Z);
				NUE[I] = SimDirToUE(WeldedRotor.Norm[I].X, WeldedRotor.Norm[I].Y, WeldedRotor.Norm[I].Z).GetSafeNormal();
				UV[I] = FVector2D(0.5 + WeldedRotor.Pos[I].Z / 0.36, 0.5 + WeldedRotor.Pos[I].Y / 0.36);
			}
			WheelMeshes[W]->CreateMeshSection_LinearColor(2, VUE, UETri, NUE, UV, Cols, EmptyTan, false);
			WheelMeshes[W]->SetMaterial(2, RotorMIDs.IsValidIndex(W) && RotorMIDs[W] ? RotorMIDs[W].Get() : EngineMID.Get());
		}
	}

	return SkinnedEntries.Num() > 0;
}

void AKineticCarActor::BuildProceduralE92Fallback()
{
	FTriBucket Chassis, Hood, FrontBumper, RearBumper, DoorFL, DoorFR, Glass;
	AppendSimBoxToBucket(FrontBumper, FVector3d(0.0, 0.44, 2.22), FVector3d(0.86, 0.22, 0.14), 8, 3, 2);
	AppendSimBoxToBucket(Chassis,     FVector3d(0.81, 0.62, 1.38), FVector3d(0.11, 0.27, 0.74), 2, 4, 8);
	AppendSimBoxToBucket(Chassis,     FVector3d(-0.81, 0.62, 1.38), FVector3d(0.11, 0.27, 0.74), 2, 4, 8);
	AppendSimBoxToBucket(DoorFL,      FVector3d(0.86, 0.62, 0.12), FVector3d(0.07, 0.31, 0.56), 2, 4, 6);
	AppendSimBoxToBucket(DoorFR,      FVector3d(-0.86, 0.62, 0.12), FVector3d(0.07, 0.31, 0.56), 2, 4, 6);
	AppendSimBoxToBucket(Chassis,     FVector3d(0.0, 0.62, -1.32), FVector3d(0.88, 0.32, 0.88), 8, 4, 8);
	AppendSimBoxToBucket(RearBumper,  FVector3d(0.0, 0.46, -2.24), FVector3d(0.85, 0.21, 0.12), 6, 3, 2);
	AppendSimBoxToBucket(Chassis,     FVector3d(0.0, 1.40, -0.48), FVector3d(0.60, 0.04, 0.58), 6, 1, 6);
	AppendSimBoxToBucket(Hood,        FVector3d(0.0, 0.88, 1.38), FVector3d(0.74, 0.04, 0.74), 8, 1, 10);
	AppendSimBoxToBucket(Glass,       FVector3d(0.0, 1.16, 0.34), FVector3d(0.66, 0.22, 0.32), 6, 3, 3);

	RegisterSkinnedEntry(Chassis,     PaintMID, TEXT("fallback_chassis"),     EPartId::Chassis,     false, true, 0.14, 2);
	RegisterSkinnedEntry(Hood,        PaintMID, TEXT("fallback_hood"),        EPartId::Hood,        false, true, 0.06, 2);
	RegisterSkinnedEntry(FrontBumper, PaintMID, TEXT("fallback_frontBumper"), EPartId::FrontBumper, false, true, 0.06, 2);
	RegisterSkinnedEntry(RearBumper,  PaintMID, TEXT("fallback_rearBumper"),  EPartId::RearBumper,  false, true, 0.14, 2);
	RegisterSkinnedEntry(DoorFL,      PaintMID, TEXT("fallback_doorFL"),      EPartId::DoorFL,      false, true, 0.14, 2);
	RegisterSkinnedEntry(DoorFR,      PaintMID, TEXT("fallback_doorFR"),      EPartId::DoorFR,      false, true, 0.14, 2);
	const int32 WIdx = RegisterSkinnedEntry(Glass, GlassMID, TEXT("fallback_windshield"), EPartId::Chassis, true, false, 0.135, 2);
	if (WIdx >= 0) SkinnedEntries[WIdx].bIsWindshield = true;
}

void AKineticCarActor::BuildUndercarriageDetails()
{
	// Deformable underbody floor pan, front undertray, twin exhaust pipes & B-pillars skinned to soft-body cage!
	FTriBucket FloorBucket, ExhaustBucket;
	AppendSimBoxToBucket(FloorBucket, FVector3d(0.0, 0.235, 1.48), FVector3d(0.62, 0.014, 0.42), 3, 1, 3);
	AppendSimBoxToBucket(FloorBucket, FVector3d(0.0, 0.24, -0.10), FVector3d(0.66, 0.016, 1.08), 3, 1, 5);
	AppendSimBoxToBucket(FloorBucket, FVector3d(0.0, 0.34, 1.82),  FVector3d(0.66, 0.11, 0.03),  4, 1, 1);
	for (double S : { -1.0, 1.0 })
	{
		AppendSimBoxToBucket(FloorBucket, FVector3d(S * 0.70, 0.73, -0.43), FVector3d(0.035, 0.38, 0.06), 1, 3, 1);
		AppendSimBoxToBucket(FloorBucket, FVector3d(S * 0.70, 0.29,  0.06), FVector3d(0.045, 0.045, 0.54), 1, 1, 3);
		AppendSimBoxToBucket(ExhaustBucket, FVector3d(S * 0.14, 0.21, -0.56), FVector3d(0.025, 0.025, 1.25), 1, 1, 6);
	}
	AppendSimBoxToBucket(ExhaustBucket, FVector3d(0.0, 0.285, -2.02), FVector3d(0.38, 0.08, 0.18), 3, 1, 2);

	const int32 FIdx = RegisterSkinnedEntry(FloorBucket, PolymerMID, TEXT("underbody_floor"), EPartId::Chassis, false, false, 0.0, 0);
	if (FIdx >= 0) SkinnedEntries[FIdx].BuckleAmp = 0.006;
	const int32 EIdx = RegisterSkinnedEntry(ExhaustBucket, ExhaustMID, TEXT("underbody_exhaust"), EPartId::Chassis, false, false, 0.0, 0);
	if (EIdx >= 0) SkinnedEntries[EIdx].BuckleAmp = 0.006;
}

void AKineticCarActor::BuildWheelMeshes()
{
	TArray<FProcMeshTangent> EmptyTan;
	for (int32 I = 0; I < 4; ++I)
	{
		const double Side = (I == 0 || I == 2) ? 1.0 : -1.0;
		UProceduralMeshComponent* WM = WheelMeshes[I];

		// Section 0: Exact 25-point profiled tire lathe (8 mm vs 1.6 mm groove depth!)
		BuildProfiledTire(WheelStates[I], Side, SoftCar.bWornTires, WM, TireMID);

		// Section 1: Imported BMW forged rim (for DentRim) or fallback cylinder
		if (WheelStates[I].bHasImportedRim)
		{
			WM->CreateMeshSection_LinearColor(
				1, WheelStates[I].RimOutPosUE, WheelStates[I].RimIndicesUE,
				WheelStates[I].RimOutNormUE, WheelStates[I].RimUVs, WheelStates[I].RimColors, EmptyTan, false);
			WM->SetMaterial(1, TrimMID);
		}
		else
		{
			BuildFallbackWheelCylinder(WM, 1, 23.f, 27.5f, 16, FLinearColor(0.14f, 0.15f, 0.17f), TrimMID);
		}

		// Section 2: Brake rotor (only build fallback if imported rotor wasn't populated)
		if (!WheelStates[I].bHasImportedRotor)
		{
			BuildFallbackWheelCylinder(WM, 2, 18.f, 4.f, 16, FLinearColor(0.65f, 0.68f, 0.72f), RotorMIDs.IsValidIndex(I) && RotorMIDs[I] ? RotorMIDs[I].Get() : EngineMID.Get());
		}

		// Non-spinning 6-piston red M brake caliper (front aft -0.153m vs rear fwd +0.153m, tilted ±0.23 rad!)
		BuildCaliperMesh(CaliperMeshes[I], Side, I < 2, CaliperMID);
	}
}

void AKineticCarActor::BuildEngineBayMesh()
{
	EngineBayMesh->ClearAllMeshSections();
	TArray<FVector> V, N; TArray<int32> T; TArray<FVector2D> UV; TArray<FLinearColor> C;
	// S65 4.0L V8 Block + Twin Valve Covers + Carbon Intake Plenum (local around engine center)
	BuildStaticBoxUE(V, T, N, UV, C, FVector3d(0.0, -0.14, 0.0),  FVector3d(0.16, 0.05, 0.28), FLinearColor(0.15f, 0.17f, 0.21f));
	BuildStaticBoxUE(V, T, N, UV, C, FVector3d(0.0, -0.02, 0.0),  FVector3d(0.18, 0.10, 0.29), FLinearColor(0.60f, 0.63f, 0.68f));
	BuildStaticBoxUE(V, T, N, UV, C, FVector3d(0.18, 0.11, 0.0),  FVector3d(0.08, 0.07, 0.27), FLinearColor(0.12f, 0.14f, 0.17f));
	BuildStaticBoxUE(V, T, N, UV, C, FVector3d(-0.18, 0.11, 0.0), FVector3d(0.08, 0.07, 0.27), FLinearColor(0.12f, 0.14f, 0.17f));
	BuildStaticBoxUE(V, T, N, UV, C, FVector3d(0.0, 0.18, 0.02),  FVector3d(0.16, 0.06, 0.26), FLinearColor(0.18f, 0.19f, 0.22f));

	TArray<FProcMeshTangent> EmptyTan;
	EngineBayMesh->CreateMeshSection_LinearColor(0, V, T, N, UV, C, EmptyTan, false);
	if (EngineMID) EngineBayMesh->SetMaterial(0, EngineMID);
}

void AKineticCarActor::BuildAirbagMesh()
{
	AirbagMesh->ClearAllMeshSections();
	TArray<FVector> V, N; TArray<int32> T; TArray<FVector2D> UV; TArray<FLinearColor> C;
	const FLinearColor Nylon(0.76f, 0.76f, 0.72f);

	auto AppendPillowUE = [&](const FVector3d& CenterSim, const FVector3d& RadiiSim, int32 SegU, int32 SegV)
	{
		const int32 Base = V.Num();
		for (int32 Iv = 0; Iv <= SegV; ++Iv)
		{
			const double Phi = (static_cast<double>(Iv) / SegV) * UE_DOUBLE_PI;
			const double Sp = FMath::Sin(Phi), Cp = FMath::Cos(Phi);
			for (int32 Iu = 0; Iu <= SegU; ++Iu)
			{
				const double Theta = (static_cast<double>(Iu) / SegU) * UE_DOUBLE_TWO_PI;
				const double St = FMath::Sin(Theta), Ct = FMath::Cos(Theta);
				const FVector3d Unit(Sp * Ct, Cp, Sp * St);
				const FVector3d PSim(
					CenterSim.X + Unit.X * RadiiSim.X,
					CenterSim.Y + Unit.Y * RadiiSim.Y,
					CenterSim.Z + Unit.Z * RadiiSim.Z);
				V.Add(SimToUE(PSim.X, PSim.Y, PSim.Z));
				N.Add(SimDirToUE(Unit.X, Unit.Y, Unit.Z).GetSafeNormal());
				UV.Add(FVector2D(static_cast<float>(Iu) / SegU, static_cast<float>(Iv) / SegV));
				C.Add(Nylon);
			}
		}
		const int32 Stride = SegU + 1;
		for (int32 Iv = 0; Iv < SegV; ++Iv)
		{
			for (int32 Iu = 0; Iu < SegU; ++Iu)
			{
				const int32 A = Base + Iv * Stride + Iu;
				const int32 B = A + 1;
				const int32 D = A + Stride;
				const int32 E = D + 1;
				T.Add(A); T.Add(B); T.Add(D);
				T.Add(B); T.Add(E); T.Add(D);
			}
		}
	};

	// Sculpted woven-nylon SRS pillows neatly tucked INSIDE BMW E92 greenhouse (never poking through roof!)
	AppendPillowUE(FVector3d( 0.34, 0.80,  0.22), FVector3d(0.16, 0.15, 0.10), 14, 10); // Driver steering pillow
	AppendPillowUE(FVector3d(-0.34, 0.82,  0.26), FVector3d(0.20, 0.16, 0.12), 14, 10); // Passenger dash cushion
	AppendPillowUE(FVector3d( 0.54, 1.04, -0.06), FVector3d(0.032, 0.095, 0.42), 12, 8); // Left roof-rail curtain
	AppendPillowUE(FVector3d(-0.54, 1.04, -0.06), FVector3d(0.032, 0.095, 0.42), 12, 8); // Right roof-rail curtain

	TArray<FProcMeshTangent> EmptyTan;
	AirbagMesh->CreateMeshSection_LinearColor(0, V, T, N, UV, C, EmptyTan, false);
	if (AirbagMID) AirbagMesh->SetMaterial(0, AirbagMID);
}

void AKineticCarActor::BuildContactShadowMesh()
{
	if (!ContactShadowMesh) return;
	ContactShadowMesh->ClearAllMeshSections();
	// BMW E92 footprint soft ambient grounding shadow (4.36m x 1.92m)
	const float HalfLen = 218.f;
	const float HalfWid = 96.f;
	TArray<FVector> V = {
		FVector(-HalfLen, -HalfWid, 0.f),
		FVector( HalfLen, -HalfWid, 0.f),
		FVector( HalfLen,  HalfWid, 0.f),
		FVector(-HalfLen,  HalfWid, 0.f)
	};
	TArray<int32> T = { 0, 2, 1, 0, 3, 2 };
	TArray<FVector> N = { FVector::UpVector, FVector::UpVector, FVector::UpVector, FVector::UpVector };
	TArray<FVector2D> UV = { FVector2D(0, 0), FVector2D(1, 0), FVector2D(1, 1), FVector2D(0, 1) };
	TArray<FLinearColor> C = { FLinearColor::Black, FLinearColor::Black, FLinearColor::Black, FLinearColor::Black };
	TArray<FProcMeshTangent> EmptyTan;
	ContactShadowMesh->CreateMeshSection_LinearColor(0, V, T, N, UV, C, EmptyTan, false);
	if (UMaterialInterface* ShadowMat = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Materials/M_ContactShadow.M_ContactShadow")))
	{
		ContactShadowMesh->SetMaterial(0, ShadowMat);
	}
}

void AKineticCarActor::ResetCar(const FVector& SimPos, double SpawnYaw, double InitialSpeedKmh, bool bEnableCruise)
{
	SoftCar.Reset(SimPos, SpawnYaw);
	if (InitialSpeedKmh > 0.0)
	{
		SoftCar.SetInitialVelocity(InitialSpeedKmh);
		if (bEnableCruise)
		{
			SoftCar.bHasCruiseTarget = true;
			SoftCar.CruiseTargetSpeed = InitialSpeedKmh / 3.6;
		}
	}

	for (FSkinnedBodyEntry& Entry : SkinnedEntries)
	{
		Entry.LooseLiftYSim = 0.0;
	}
	WindshieldFractureBlend = 0.0f;
	RearGlassFractureBlend = 0.0f;
	for (int32 I = 0; I < 4; ++I) { DetachedWheelRoll[I] = 0.f; DetachedWheelSpin[I] = 0.f; }
	if (GlassMID) GlassMID->SetScalarParameterValue(TEXT("Fracture"), 0.0f);
	if (RearGlassMID) RearGlassMID->SetScalarParameterValue(TEXT("Fracture"), 0.0f);

	SmoothedCamFocusUE = SimToUE(SoftCar.Basis.Pos);
	SmoothedCamFwdUE = SimDirToUE(SoftCar.Basis.Forward.X, SoftCar.Basis.Forward.Y, SoftCar.Basis.Forward.Z).GetSafeNormal();

	UpdateMechanicalVisuals();
	UpdateSuspensionVisuals();
	UpdateDeformableBody(0.016f);
	UpdateWheelsAndMechanics(0.016f);
	UpdateAirbagsAndLights();
}

void AKineticCarActor::RunDeterministicCrash(double SpeedKmh, int32 PhysicsFrames60Hz)
{
	if (!WorldManager) return;
	WorldManager->BuildCrashCorridorForShowcase();
	ResetCar(FVector(0.0, 0.03, 65.0 - 30.0), 0.0, SpeedKmh, true);
	for (int32 F = 0; F < PhysicsFrames60Hz; ++F)
	{
		SoftCar.Step(1.0 / 60.0, WorldManager->PhysicsWorld);
	}
	// Translate crushed wreck neatly to Showcase turntable origin (0, y, 0)
	const FVector CurPos = SoftCar.Basis.FloorPos;
	for (FSoftNode& N : SoftCar.Nodes)
	{
		N.X -= CurPos.X;
		N.Z -= CurPos.Z;
		N.Vx = N.Vy = N.Vz = 0.0;
	}
	SoftCar.bHasCruiseTarget = false;
	SoftCar.Step(1.0 / 240.0, WorldManager->PhysicsWorld);
	UpdateMechanicalVisuals();
	UpdateSuspensionVisuals();
	UpdateDeformableBody(0.5f);
	UpdateWheelsAndMechanics(0.016f);
	UpdateAirbagsAndLights();
}

void AKineticCarActor::CycleCameraMode()
{
	CameraMode = static_cast<EKineticCameraMode>((static_cast<uint8>(CameraMode) + 1) % 4);
}

void AKineticCarActor::CycleMeshViewMode()
{
	MeshViewMode = static_cast<EKineticMeshViewMode>((static_cast<uint8>(MeshViewMode) + 1) % 3);
	BodyMesh->SetVisibility(MeshViewMode != EKineticMeshViewMode::SkeletonOnly);
}

void AKineticCarActor::CycleTimeScale()
{
	if (SimTimeScale > 0.5f) SimTimeScale = 0.25f;
	else if (SimTimeScale > 0.15f) SimTimeScale = 0.10f;
	else SimTimeScale = 1.0f;
}

void AKineticCarActor::ToggleHoodRemoved()
{
	bHoodRemoved = !bHoodRemoved;
}

void AKineticCarActor::ToggleAudioMute()
{
	bAudioMuted = !bAudioMuted;
}

void AKineticCarActor::SetOrbitCameraView(float YawDeg, float PitchDeg, float DistanceCm)
{
	CameraMode = EKineticCameraMode::Orbit;
	OrbitYawDeg = YawDeg;
	OrbitPitchDeg = PitchDeg;
	OrbitDistanceCm = DistanceCm;
	SmoothedCamFocusUE = SimToUE(SoftCar.Basis.Pos);
	UpdateCamera(0.016f);
}

void AKineticCarActor::HandlePlayerInput(float DeltaSeconds)
{
	APlayerController* PC = Cast<APlayerController>(GetController());
	if (!PC) PC = GetWorld()->GetFirstPlayerController();
	if (!PC) return;

	const bool bFwd = PC->IsInputKeyDown(EKeys::W) || PC->IsInputKeyDown(EKeys::Up);
	const bool bBack = PC->IsInputKeyDown(EKeys::S) || PC->IsInputKeyDown(EKeys::Down);
	const bool bLeft = PC->IsInputKeyDown(EKeys::A) || PC->IsInputKeyDown(EKeys::Left);
	const bool bRight = PC->IsInputKeyDown(EKeys::D) || PC->IsInputKeyDown(EKeys::Right);
	const bool bHand = PC->IsInputKeyDown(EKeys::SpaceBar);

	if (bFwd || bBack) SoftCar.bHasCruiseTarget = false;
	SoftCar.Throttle = bFwd ? 1.0 : 0.0;
	SoftCar.Brake = bBack ? 1.0 : 0.0;
	SoftCar.SteerInput = (bLeft ? 1.0 : 0.0) - (bRight ? 1.0 : 0.0);
	SoftCar.bHandbrake = bHand;

	if (CameraMode == EKineticCameraMode::Orbit)
	{
		if (PC->IsInputKeyDown(EKeys::LeftMouseButton) || PC->IsInputKeyDown(EKeys::RightMouseButton))
		{
			float Dx = 0.f, Dy = 0.f;
			PC->GetInputMouseDelta(Dx, Dy);
			OrbitYawDeg += Dx * 2.2f;
			OrbitPitchDeg = FMath::Clamp(OrbitPitchDeg + Dy * 1.8f, -72.f, -4.f);
		}
		if (PC->WasInputKeyJustPressed(EKeys::MouseScrollUp)) OrbitDistanceCm = FMath::Clamp(OrbitDistanceCm - 45.f, 220.f, 1200.f);
		if (PC->WasInputKeyJustPressed(EKeys::MouseScrollDown)) OrbitDistanceCm = FMath::Clamp(OrbitDistanceCm + 45.f, 220.f, 1200.f);
	}

	if (PC->WasInputKeyJustPressed(EKeys::C)) CycleCameraMode();
	if (PC->WasInputKeyJustPressed(EKeys::V)) CycleMeshViewMode();
	if (PC->WasInputKeyJustPressed(EKeys::T)) CycleTimeScale();
	if (PC->WasInputKeyJustPressed(EKeys::M)) ToggleAudioMute();
	if (PC->WasInputKeyJustPressed(EKeys::H)) bShowHUD = !bShowHUD;
	if (PC->WasInputKeyJustPressed(EKeys::U)) ToggleHoodRemoved();
	if (PC->WasInputKeyJustPressed(EKeys::K)) SoftCar.bAbsEnabled = !SoftCar.bAbsEnabled;
	if (PC->WasInputKeyJustPressed(EKeys::J)) SoftCar.bEspEnabled = !SoftCar.bEspEnabled;
	if (PC->WasInputKeyJustPressed(EKeys::N)) SoftCar.bWornTires = !SoftCar.bWornTires;

	if (WorldManager)
	{
		if (PC->WasInputKeyJustPressed(EKeys::R)) WorldManager->ReloadCurrentScenario();
		if (PC->WasInputKeyJustPressed(EKeys::B)) WorldManager->CycleBarrierMode();
		if (PC->WasInputKeyJustPressed(EKeys::L)) WorldManager->CycleLightingPreset();

		if (PC->WasInputKeyJustPressed(EKeys::One))   WorldManager->LoadScenario(EKineticScenario::CrashCompare);
		if (PC->WasInputKeyJustPressed(EKeys::Two))   WorldManager->LoadScenario(EKineticScenario::WetBraking);
		if (PC->WasInputKeyJustPressed(EKeys::Three)) WorldManager->LoadScenario(EKineticScenario::Aquaplaning);
		if (PC->WasInputKeyJustPressed(EKeys::Four))  WorldManager->LoadScenario(EKineticScenario::MooseTest);
		if (PC->WasInputKeyJustPressed(EKeys::Five))  WorldManager->LoadScenario(EKineticScenario::ProvingGround);
		if (PC->WasInputKeyJustPressed(EKeys::Six))   WorldManager->LoadScenario(EKineticScenario::Showcase);

		if (PC->WasInputKeyJustPressed(EKeys::F1)) WorldManager->TriggerScenarioAction(0);
		if (PC->WasInputKeyJustPressed(EKeys::F2)) WorldManager->TriggerScenarioAction(1);
		if (PC->WasInputKeyJustPressed(EKeys::F3)) WorldManager->TriggerScenarioAction(2);
		if (PC->WasInputKeyJustPressed(EKeys::F4)) WorldManager->TriggerScenarioAction(3);
		if (PC->WasInputKeyJustPressed(EKeys::F5)) WorldManager->TriggerScenarioAction(4);
		if (PC->WasInputKeyJustPressed(EKeys::F6)) WorldManager->TriggerScenarioAction(5);
		if (PC->WasInputKeyJustPressed(EKeys::F7)) WorldManager->TriggerScenarioAction(6);
		if (PC->WasInputKeyJustPressed(EKeys::F8))
		{
			if (GCinemaDirector.bActive) GCinemaDirector.Stop(this);
			else GCinemaDirector.Start(this, false);
		}
	}
}

void AKineticCarActor::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);

	HandlePlayerInput(DeltaSeconds);

#if WITH_EDITOR
	{
		static double LastCmdCheck = 0.0;
		const double Now = FPlatformTime::Seconds();
		if (Now - LastCmdCheck > 0.2)
		{
			LastCmdCheck = Now;
			const FString CmdPath = FPaths::ProjectSavedDir() / TEXT("Logs/kinetic_cmd.txt");
			FString CmdLine;
			if (FPaths::FileExists(CmdPath) && FFileHelper::LoadFileToString(CmdLine, *CmdPath))
			{
				IFileManager::Get().Delete(*CmdPath);
				CmdLine.TrimStartAndEndInline();
				if (!CmdLine.IsEmpty() && GEngine)
				{
					GEngine->Exec(GetWorld(), *FString::Printf(TEXT("Kinetic.Test %s"), *CmdLine));
				}
			}
		}
	}
#endif

	// 6-Act Cinematic Showcase Director (live F8 preview OR deterministic 1920x1080 HD frame recording!)
	if (GCinemaDirector.bActive && WorldManager)
	{
		if (GCinemaDirector.bRecording)
		{
			if (GCinemaDirector.bWaitingForShot)
			{
				if (FScreenshotRequest::IsScreenshotRequested() || GIsHighResScreenshot)
				{
					if (MeshViewMode != EKineticMeshViewMode::Normal) DrawSoftBodyDebugSkeleton();
					return;
				}
				GCinemaDirector.bWaitingForShot = false;
			}
			if (GCinemaDirector.WarmupTicks > 0)
			{
				--GCinemaDirector.WarmupTicks;
				GCinemaDirector.ApplyCamera(this, 0.0);
				if (MeshViewMode != EKineticMeshViewMode::Normal) DrawSoftBodyDebugSkeleton();
				return;
			}
		}

		const int32 TotalActFrames = FKineticCinemaDirector::ActFrames[GCinemaDirector.ActIndex];
		const double Progress = static_cast<double>(GCinemaDirector.ActFrame) / FMath::Max(1, TotalActFrames - 1);

		// Act-specific scripted triggers
		if (GCinemaDirector.ActIndex == 2 && GCinemaDirector.ActFrame == 34)
		{
			bHoodRemoved = true;
		}
		else if (GCinemaDirector.ActIndex == 4 && GCinemaDirector.ActFrame == 28)
		{
			MeshViewMode = EKineticMeshViewMode::XRay;
		}
		else if (GCinemaDirector.ActIndex == 5)
		{
			if (GCinemaDirector.ActFrame >= 24)
			{
				SoftCar.bHasCruiseTarget = false;
				SoftCar.Throttle = 0.0;
				SoftCar.Brake = 1.0;
				SoftCar.SteerInput = 0.55;
			}
		}

		const double BaseDt = GCinemaDirector.bRecording ? FKineticCinemaDirector::FrameDt24 : FMath::Min(static_cast<double>(DeltaSeconds), 0.04);
		const double SimDt = BaseDt * GCinemaDirector.GetActTimeScale();

		if (WorldManager->CurrentScenario != EKineticScenario::Showcase && GCinemaDirector.ActIndex != 0)
		{
			SoftCar.Step(SimDt, WorldManager->PhysicsWorld);
			WorldManager->PhysicsWorld.UpdateCones(SimDt);
			if (SoftCar.ImpactEvents.Num() > 0)
			{
				for (const FImpactEvent& Ev : SoftCar.ImpactEvents) WorldManager->SpawnImpactVFX(Ev);
				SoftCar.ImpactEvents.Reset();
			}
			for (int32 Wi = 0; Wi < SoftCar.Wheels.Num(); ++Wi)
			{
				WorldManager->EmitWheelVFX(Wi, SoftCar.Wheels[Wi]);
			}
		}

		UpdateMechanicalVisuals();
		UpdateSuspensionVisuals();
		UpdateDeformableBody(static_cast<float>(BaseDt));
		UpdateWheelsAndMechanics(static_cast<float>(BaseDt));
		UpdateAirbagsAndLights();
		GCinemaDirector.ApplyCamera(this, Progress);
		if (MeshViewMode != EKineticMeshViewMode::Normal) DrawSoftBodyDebugSkeleton();

		if (GCinemaDirector.bRecording)
		{
			const FBeamStats BStats = SoftCar.GetBeamStats();
			const FCrashPulseReport PulseRep = SoftCar.Pulse.BuildReport();
			const double PeakGVal = (PulseRep.bValid && PulseRep.PeakG > 0.1) ? PulseRep.PeakG : SoftCar.PeakG;
			double EnergyKJ = SoftCar.GetKineticEnergyKJ();
			if (SoftCar.bEnergyInitialized)
			{
				const FEnergyReport ERep = SoftCar.Energy.BuildReport(SoftCar.Nodes, SoftCar.Beams, SoftCar.Basis, SoftCar.CrashMetrics);
				if (ERep.Initial > 100.0) EnergyKJ = ERep.Initial / 1000.0;
			}
			const double HcMm = WorldManager->PhysicsWorld.bHasHoneycomb ? (WorldManager->PhysicsWorld.Honeycomb.MaxStroke * 1000.0) : 0.0;
			GCinemaDirector.TelemetryCsv += FString::Printf(
				TEXT("%d,%d,%.1f,%.1f,%.2f,%.1f,%.0f,%d,%d,%d,%d\n"),
				GCinemaDirector.GlobalFrame,
				GCinemaDirector.ActIndex + 1,
				SoftCar.SpeedKmh,
				PeakGVal,
				SoftCar.CrashMetrics.PeakCrushM,
				EnergyKJ,
				HcMm,
				BStats.Deformed,
				BStats.Broken,
				bHoodRemoved ? 1 : 0,
				MeshViewMode == EKineticMeshViewMode::XRay ? 1 : 0);

			FHighResScreenshotConfig& Cfg = GetHighResScreenshotConfig();
			Cfg.SetResolution(1920, 1080, 1.0f);
			Cfg.bMaskEnabled = false;
			Cfg.bDumpBufferVisualizationTargets = false;
			Cfg.bCaptureHDR = false;
			GIsHighResScreenshot = true;
			const FString ShotPath = GCinemaDirector.OutputDir / FString::Printf(TEXT("frame_%04d.png"), GCinemaDirector.GlobalFrame);
			FScreenshotRequest::RequestScreenshot(ShotPath, false, false);
			GCinemaDirector.bWaitingForShot = true;

			++GCinemaDirector.GlobalFrame;
			++GCinemaDirector.ActFrame;
		}
		else
		{
			GCinemaDirector.LiveTimeAccum += DeltaSeconds;
			while (GCinemaDirector.LiveTimeAccum >= FKineticCinemaDirector::FrameDt24)
			{
				GCinemaDirector.LiveTimeAccum -= FKineticCinemaDirector::FrameDt24;
				++GCinemaDirector.ActFrame;
			}
		}

		if (GCinemaDirector.ActFrame >= TotalActFrames)
		{
			if (GCinemaDirector.ActIndex + 1 < FKineticCinemaDirector::NumActs)
			{
				GCinemaDirector.SetupAct(this, GCinemaDirector.ActIndex + 1);
			}
			else if (GCinemaDirector.bRecording)
			{
				GCinemaDirector.Stop(this);
			}
			else
			{
				GCinemaDirector.SetupAct(this, 0); // Loop cleanly in live F8 mode!
			}
		}
		return;
	}

	const double SimDt = FMath::Min(static_cast<double>(DeltaSeconds), 0.04) * static_cast<double>(SimTimeScale);
	if (WorldManager && WorldManager->CurrentScenario != EKineticScenario::Showcase)
	{
		SoftCar.Step(SimDt, WorldManager->PhysicsWorld);
		WorldManager->PhysicsWorld.UpdateCones(SimDt);

		if (SoftCar.ImpactEvents.Num() > 0)
		{
			for (const FImpactEvent& Ev : SoftCar.ImpactEvents)
			{
				WorldManager->SpawnImpactVFX(Ev);
				if (SoundComp && !bAudioMuted)
				{
					SoundComp->TriggerImpactSound(static_cast<float>(Ev.Intensity), Ev.Kind);
				}
			}
			SoftCar.ImpactEvents.Reset();
		}

		// Live tire skidmarks, tire smoke, gravel dust & aquaplaning water spray per wheel
		for (int32 Wi = 0; Wi < SoftCar.Wheels.Num(); ++Wi)
		{
			WorldManager->EmitWheelVFX(Wi, SoftCar.Wheels[Wi]);
		}
	}

	UpdateMechanicalVisuals();
	UpdateSuspensionVisuals();
	UpdateDeformableBody(DeltaSeconds);
	UpdateWheelsAndMechanics(DeltaSeconds);
	UpdateAirbagsAndLights();
	UpdateCamera(DeltaSeconds);

	if (SoundComp)
	{
		double MaxSkid = 0.0, MaxWater = 0.0;
		for (const FSoftWheel& W : SoftCar.Wheels)
		{
			MaxSkid = FMath::Max(MaxSkid, W.SkidIntensity);
			MaxWater = FMath::Max(MaxWater, W.WaterIntensity);
		}
		SoundComp->UpdateVehicleAudio(
			static_cast<float>(SoftCar.Rpm),
			static_cast<float>(SoftCar.Throttle),
			static_cast<float>(MaxSkid),
			static_cast<float>(MaxWater),
			SoftCar.bEngineAlive,
			bAudioMuted);
	}

	if (MeshViewMode != EKineticMeshViewMode::Normal)
	{
		DrawSoftBodyDebugSkeleton();
	}
}

void AKineticCarActor::UpdateMechanicalVisuals()
{
	// Track S65 V8 OBB & live EngineBay transform from its 5 rigid nodes, plus update CoolingPack!
	const FSoftNode* Eng = SoftCar.FindNode(TEXT("engine"));
	const FSoftNode* FL = SoftCar.FindNode(TEXT("eng_fl"));
	const FSoftNode* FR = SoftCar.FindNode(TEXT("eng_fr"));
	const FSoftNode* RL = SoftCar.FindNode(TEXT("eng_rl"));
	const FSoftNode* RR = SoftCar.FindNode(TEXT("eng_rr"));

	FVector3d EngCenterSim(0.0, 0.44, 1.19);
	FQuat EngQuatSim = FQuat::Identity;

	if (Eng && FL && FR && RL && RR)
	{
		EngCenterSim = FVector3d(
			(FL->X + FR->X + RL->X + RR->X) * 0.25,
			(FL->Y + FR->Y + RL->Y + RR->Y) * 0.25,
			(FL->Z + FR->Z + RL->Z + RR->Z) * 0.25);

		FVector3d EF(
			((FL->X + FR->X) - (RL->X + RR->X)) * 0.5,
			((FL->Y + FR->Y) - (RL->Y + RR->Y)) * 0.5,
			((FL->Z + FR->Z) - (RL->Z + RR->Z)) * 0.5);
		EF = EF.GetSafeNormal();

		FVector3d EL(
			((FL->X + RL->X) - (FR->X + RR->X)) * 0.5,
			((FL->Y + RL->Y) - (FR->Y + RR->Y)) * 0.5,
			((FL->Z + RL->Z) - (FR->Z + RR->Z)) * 0.5);
		EL = EL.GetSafeNormal();

		FVector3d EU = FVector3d::CrossProduct(EF, EL).GetSafeNormal();
		EL = FVector3d::CrossProduct(EU, EF).GetSafeNormal();

		// Exact CarVisuals.js EngineOBB center (+0.05m along EU so hood/fenders never sink into V8 plenum!)
		const FVector3d ObbCenter = EngCenterSim + EU * 0.05;
		EngineOBB.Cx = ObbCenter.X; EngineOBB.Cy = ObbCenter.Y; EngineOBB.Cz = ObbCenter.Z;
		EngineOBB.Lx = EL.X; EngineOBB.Ly = EL.Y; EngineOBB.Lz = EL.Z;
		EngineOBB.Ux = EU.X; EngineOBB.Uy = EU.Y; EngineOBB.Uz = EU.Z;
		EngineOBB.Fx = EF.X; EngineOBB.Fy = EF.Y; EngineOBB.Fz = EF.Z;
		EngineOBB.Hx = 0.30; EngineOBB.Hy = 0.25; EngineOBB.Hz = 0.35;

		// Build UE transform for EngineBayMesh
		const FVector EF_UE = SimDirToUE(EF.X, EF.Y, EF.Z).GetSafeNormal();
		const FVector ER_UE = SimDirToUE(-EL.X, -EL.Y, -EL.Z).GetSafeNormal();
		const FVector EU_UE = SimDirToUE(EU.X, EU.Y, EU.Z).GetSafeNormal();
		EngineBayMesh->SetWorldLocationAndRotation(SimToUE(EngCenterSim.X, EngCenterSim.Y, EngCenterSim.Z), FMatrix(EF_UE, ER_UE, EU_UE, FVector::ZeroVector).ToQuat());

		// SIM rotation matrix [EL, EU, EF] as FQuat for hose attachment point
		EngQuatSim = FMatrix(FVector(EL), FVector(EU), FVector(EF), FVector::ZeroVector).ToQuat();
	}

	// Exact CarVisuals.js shock-tower strut brace endpoints: lerp(f1_tl, f1_tm, 0.32) - eu * 0.16 (rest y = 0.727m, NEVER pokes through closed hood!)
	const FSoftNode* F1TL = SoftCar.FindNode(TEXT("f1_tl"));
	const FSoftNode* F1TR = SoftCar.FindNode(TEXT("f1_tr"));
	const FSoftNode* F1TM = SoftCar.FindNode(TEXT("f1_tm"));
	const FVector3d Left(SoftCar.Basis.Left.X, SoftCar.Basis.Left.Y, SoftCar.Basis.Left.Z);
	const FVector3d Up(SoftCar.Basis.Up.X, SoftCar.Basis.Up.Y, SoftCar.Basis.Up.Z);
	const FVector3d EU_Vec(EngineOBB.Ux, EngineOBB.Uy, EngineOBB.Uz);

	FVector3d BraceL = (F1TL && F1TM)
		? (FMath::Lerp(FVector3d(F1TL->X, F1TL->Y, F1TL->Z), FVector3d(F1TM->X, F1TM->Y, F1TM->Z), 0.32) - EU_Vec * 0.16)
		: (EngCenterSim + Left * 0.517 + Up * 0.28);
	FVector3d BraceR = (F1TR && F1TM)
		? (FMath::Lerp(FVector3d(F1TR->X, F1TR->Y, F1TR->Z), FVector3d(F1TM->X, F1TM->Y, F1TM->Z), 0.32) - EU_Vec * 0.16)
		: (EngCenterSim - Left * 0.517 + Up * 0.28);
	CoolingPack.Update(CoolingPackMesh, SoftCar, EngCenterSim, EngQuatSim, BraceL, BraceR);
}

void AKineticCarActor::UpdateSuspensionVisuals()
{
	if (!SuspensionMesh || SoftCar.Nodes.Num() == 0) return;

	// Live 3D M-Sport Coilover Springs, Red Dampers & Aluminum Wishbones tracked to soft-body strut beams!
	TArray<FVector> V, N;
	TArray<int32> T;
	TArray<FVector2D> UV;
	TArray<FLinearColor> C;

	auto AddLinkRod = [&](const FVector3d& P0Sim, const FVector3d& P1Sim, float RadiusCm, const FLinearColor& Col)
	{
		const FVector A = SimToUE(P0Sim.X, P0Sim.Y, P0Sim.Z);
		const FVector B = SimToUE(P1Sim.X, P1Sim.Y, P1Sim.Z);
		const FVector Axis = (B - A);
		const float Len = Axis.Size();
		if (Len < 1.f) return;
		const FVector Dir = Axis / Len;
		FVector Side = FVector::CrossProduct(Dir, FVector::UpVector);
		if (Side.SizeSquared() < 1e-4f) Side = FVector::RightVector;
		Side.Normalize();
		const FVector Orth = FVector::CrossProduct(Dir, Side).GetSafeNormal();

		constexpr int32 Segs = 6;
		const int32 Base = V.Num();
		for (int32 I = 0; I <= Segs; ++I)
		{
			const float Ang = (static_cast<float>(I) / Segs) * UE_TWO_PI;
			const FVector Off = (Side * FMath::Cos(Ang) + Orth * FMath::Sin(Ang)) * RadiusCm;
			const FVector Nm = Off.GetSafeNormal();
			V.Add(A + Off); N.Add(Nm); UV.Add(FVector2D(static_cast<float>(I) / Segs, 0.f)); C.Add(Col);
			V.Add(B + Off); N.Add(Nm); UV.Add(FVector2D(static_cast<float>(I) / Segs, 1.f)); C.Add(Col);
		}
		for (int32 I = 0; I < Segs; ++I)
		{
			const int32 K = Base + I * 2;
			T.Add(K); T.Add(K + 1); T.Add(K + 2);
			T.Add(K + 2); T.Add(K + 1); T.Add(K + 3);
		}
	};

	const FLinearColor YellowSpring(0.96f, 0.78f, 0.04f, 1.f);
	const FLinearColor RedDamper(0.84f, 0.10f, 0.08f, 1.f);
	const FLinearColor AluArm(0.68f, 0.72f, 0.78f, 1.f);

	for (const FSoftBeam& Bm : SoftCar.Beams)
	{
		if (!Bm.bIsStrut || Bm.bBroken) continue;
		const FSoftNode& NA = SoftCar.Nodes[Bm.A];
		const FSoftNode& NB = SoftCar.Nodes[Bm.B];
		const FVector3d PA(NA.X, NA.Y, NA.Z);
		const FVector3d PB(NB.X, NB.Y, NB.Z);
		const bool bVerticalCoilover = FMath::Abs(NA.Ly - NB.Ly) > 0.25;
		if (bVerticalCoilover)
		{
			// Stop coilover neatly inside the shock tower (72% height) so yellow spring never pokes through fender crown!
			const FVector3d LowPt = (NA.Ly < NB.Ly) ? PA : PB;
			const FVector3d HighPt = (NA.Ly < NB.Ly) ? PB : PA;
			const FVector3d TowerTop = FMath::Lerp(LowPt, HighPt, 0.72);
			const FVector3d Mid = FMath::Lerp(LowPt, TowerTop, 0.52);
			AddLinkRod(LowPt, Mid, 2.0f, RedDamper);
			AddLinkRod(Mid, TowerTop, 3.2f, YellowSpring);
		}
		else
		{
			AddLinkRod(PA, PB, 1.8f, AluArm);
		}
	}

	TArray<FProcMeshTangent> EmptyTan;
	if (V.Num() > 0)
	{
		SuspensionMesh->CreateMeshSection_LinearColor(0, V, T, N, UV, C, EmptyTan, false);
		if (CutMetalMID) SuspensionMesh->SetMaterial(0, CutMetalMID);
	}
	else
	{
		SuspensionMesh->ClearAllMeshSections();
	}
}

void AKineticCarActor::UpdateDeformableBody(float DeltaSeconds)
{
	if (SkinnedEntries.Num() == 0 || SoftCar.Nodes.Num() == 0) return;

	const FCarBasis& B = SoftCar.Basis;
	const FVector3d Orig(B.FloorPos.X, B.FloorPos.Y, B.FloorPos.Z);
	const double Lx = B.Left.X, Ly = B.Left.Y, Lz = B.Left.Z;
	const double Ux = B.Up.X,   Uy = B.Up.Y,   Uz = B.Up.Z;
	const double Fx = B.Forward.X, Fy = B.Forward.Y, Fz = B.Forward.Z;

	// 1. Precompute structural cage node displacements from rigid cabin frame
	const int32 CLen = CageNodeIndices.Num();
	for (int32 J = 0; J < CLen; ++J)
	{
		const FSoftNode& N = SoftCar.Nodes[CageNodeIndices[J]];
		const double Rx = N.Lx - RefOriginSim.X;
		const double Ry = N.Ly - RefOriginSim.Y;
		const double Rz = N.Lz - RefOriginSim.Z;
		const double PredX = Orig.X + Lx * Rx + Ux * Ry + Fx * Rz;
		const double PredY = Orig.Y + Ly * Rx + Uy * Ry + Fy * Rz;
		const double PredZ = Orig.Z + Lz * Rx + Uz * Ry + Fz * Rz;
		CageDispSim[J] = FVector3d(N.X - PredX, N.Y - PredY, N.Z - PredZ);
		CageDmg[J]     = N.DamageAccum;
		CageScrape[J]  = N.ScrapeAccum;
	}

	// 2. Front wheel clearance envelopes (prevents fenders/bumper clipping into tires during crush!)
	const FWheelEnvelope WheelL = ComputeWheelEnvelope(SoftCar.Wheels[0], SoftCar.Nodes[SoftCar.Wheels[0].NodeIndex], B);
	const FWheelEnvelope WheelR = ComputeWheelEnvelope(SoftCar.Wheels[1], SoftCar.Nodes[SoftCar.Wheels[1].NodeIndex], B);
	const FEngineOBB& OBB = EngineOBB;

	FFoldEval Fold;

	// 3. Evaluate Stage 7 soft-body deformation per mesh entry
	for (FSkinnedBodyEntry& Entry : SkinnedEntries)
	{
		const bool bHiddenByHood = bHoodRemoved && Entry.PartId == EPartId::Hood;
		const bool bHiddenSideL  = Entry.bIsSideGlassLeft && SoftCar.bSideGlassLeftShattered;
		const bool bHiddenSideR  = Entry.bIsSideGlassRight && SoftCar.bSideGlassRightShattered;
		const bool bShow = (MeshViewMode != EKineticMeshViewMode::SkeletonOnly) && !bHiddenByHood && !bHiddenSideL && !bHiddenSideR;

		Entry.bVisible = bShow;
		BodyMesh->SetMeshSectionVisible(Entry.FrontSectionIdx, bShow);
		if (Entry.Shell.InnerSectionIdx >= 0) BodyMesh->SetMeshSectionVisible(Entry.Shell.InnerSectionIdx, bShow);
		if (Entry.Shell.RimSectionIdx >= 0) BodyMesh->SetMeshSectionVisible(Entry.Shell.RimSectionIdx, bShow);
		if (!bShow) continue;

		const FSoftPart* PartState = (Entry.PartId != EPartId::Chassis) ? &SoftCar.Parts[static_cast<int32>(Entry.PartId)] : nullptr;
		const bool bDetached = (PartState && PartState->bDetached && Entry.DetachBind.bValid);
		const int32 Count = Entry.BaseVertCount;
		double MaxDamage = 0.0;

		if (Entry.DetachBind.bValid)
		{
			UpdateFoldField(Entry.DetachBind, SoftCar.Nodes);
		}
		for (int32 I = 0; I < Count; ++I) Entry.LiveFold[I] = 0.0;

		if (bDetached)
		{
			FDetachGridBinding& DB = Entry.DetachBind;
			const FSoftNode& N00 = SoftCar.Nodes[DB.I00];
			const FSoftNode& N10 = SoftCar.Nodes[DB.I10];
			const FSoftNode& N01 = SoftCar.Nodes[DB.I01];
			const FSoftNode& N11 = SoftCar.Nodes[DB.I11];

			const double Cx = (N00.X + N10.X + N01.X + N11.X) * 0.25;
			const double Cy = (N00.Y + N10.Y + N01.Y + N11.Y) * 0.25;
			const double Cz = (N00.Z + N10.Z + N01.Z + N11.Z) * 0.25;

			double U1x = ((N10.X + N11.X) - (N00.X + N01.X)) * 0.5;
			double U1y = ((N10.Y + N11.Y) - (N00.Y + N01.Y)) * 0.5;
			double U1z = ((N10.Z + N11.Z) - (N00.Z + N01.Z)) * 0.5;
			const double LiveL1 = FMath::Max(1e-9, FMath::Sqrt(U1x * U1x + U1y * U1y + U1z * U1z));
			U1x /= LiveL1; U1y /= LiveL1; U1z /= LiveL1;

			const double T2x = ((N01.X + N11.X) - (N00.X + N10.X)) * 0.5;
			const double T2y = ((N01.Y + N11.Y) - (N00.Y + N10.Y)) * 0.5;
			const double T2z = ((N01.Z + N11.Z) - (N00.Z + N10.Z)) * 0.5;
			const double LiveL2 = FMath::Max(1e-9, FMath::Sqrt(T2x * T2x + T2y * T2y + T2z * T2z));

			double Nx = U1y * T2z - U1z * T2y;
			double Ny = U1z * T2x - U1x * T2z;
			double Nz = U1x * T2y - U1y * T2x;
			const double NL = FMath::Max(1e-9, FMath::Sqrt(Nx * Nx + Ny * Ny + Nz * Nz));
			Nx /= NL; Ny /= NL; Nz /= NL;

			double U2x = Ny * U1z - Nz * U1y;
			double U2y = Nz * U1x - Nx * U1z;
			double U2z = Nx * U1y - Ny * U1x;
			const double L2n = FMath::Max(1e-9, FMath::Sqrt(U2x * U2x + U2y * U2y + U2z * U2z));
			U2x /= L2n; U2y /= L2n; U2z /= L2n;

			const double S1 = FMath::Clamp(LiveL1 / DB.RestL1, 0.74, 1.02);
			const double S2 = FMath::Clamp(LiveL2 / DB.RestL2, 0.74, 1.02);

			for (int32 J = 0; J < DB.Grid.Num(); ++J)
			{
				const FSoftNode& Nd = SoftCar.Nodes[DB.Grid[J]];
				const double H = (Nd.X - Cx) * Nx + (Nd.Y - Cy) * Ny + (Nd.Z - Cz) * Nz;
				DB.Height[J] = FMath::Clamp(H - DB.RestHeight[J], -0.25, 0.25);
				DB.Damage[J] = Nd.DamageAccum;
				DB.Scrape[J] = Nd.ScrapeAccum;
				MaxDamage = FMath::Max(MaxDamage, Nd.DamageAccum);
			}

			for (int32 I = 0; I < Count; ++I)
			{
				const double C1 = DB.C1[I] * S1;
				const double C2 = DB.C2[I] * S2;
				const double PartDmg = InterpolateGrid(DB.Damage, DB.Cell[I], DB.Cols, DB.U[I], DB.V[I]);
				const double PartScr = InterpolateGrid(DB.Scrape, DB.Cell[I], DB.Cols, DB.U[I], DB.V[I]);
				const double Flex    = InterpolateGrid(DB.Height, DB.Cell[I], DB.Cols, DB.U[I], DB.V[I]);
				FoldAt(DB, I, Entry.PartId, Fold);
				Entry.LiveFold[I] = Fold.Crease;

				const double HEff = DB.H[I] + Flex + Entry.BuckleVal[I] * PartDmg * Entry.BuckleAmp + Fold.Height;
				Entry.LivePosSim[I] = FVector3d(
					Cx + U1x * C1 + U2x * C2 + Nx * HEff,
					Cy + U1y * C1 + U2y * C2 + Ny * HEff,
					Cz + U1z * C1 + U2z * C2 + Nz * HEff);

				const FVector3d& RN = Entry.RestNorm[I];
				const double N1 = RN.X * DB.U1x + RN.Y * DB.U1y + RN.Z * DB.U1z;
				const double NN = RN.X * DB.Nx  + RN.Y * DB.Ny  + RN.Z * DB.Nz;
				const double N2 = RN.X * DB.U2x + RN.Y * DB.U2y + RN.Z * DB.U2z;
				Entry.LiveNormSim[I] = FVector3d(
					U1x * N1 + Nx * NN + U2x * N2,
					U1y * N1 + Ny * NN + U2y * N2,
					U1z * N1 + Nz * NN + U2z * N2).GetSafeNormal();
				Entry.LiveDmg[I] = PartDmg;
				Entry.LiveScrape[I] = PartScr;
			}
		}
		else
		{
			FDetachGridBinding& DB = Entry.DetachBind;
			double Blend = (DB.bValid && PartState) ? FMath::Min(1.0, PartState->Damage * 4.0) : 0.0;
			if (DB.bValid && PartState)
			{
				for (int32 J = 0; J < DB.Grid.Num(); ++J)
				{
					const FSoftNode& Nd = SoftCar.Nodes[DB.Grid[J]];
					const double X = Nd.Lx - RefOriginSim.X;
					const double Y = Nd.Ly - RefOriginSim.Y;
					const double Z = Nd.Lz - RefOriginSim.Z;
					DB.Dx[J] = Nd.X - (Orig.X + Lx * X + Ux * Y + Fx * Z);
					DB.Dy[J] = Nd.Y - (Orig.Y + Ly * X + Uy * Y + Fy * Z);
					DB.Dz[J] = Nd.Z - (Orig.Z + Lz * X + Uz * Y + Fz * Z);
					DB.Damage[J] = Nd.DamageAccum;
					DB.Scrape[J] = Nd.ScrapeAccum;
					Blend = FMath::Max(Blend, FMath::Min(1.0, Nd.DamageAccum * 3.0));
				}
			}

			for (int32 I = 0; I < Count; ++I)
			{
				const FVector3d& Rel = Entry.RelPos[I];
				const int32 J0 = Entry.K0[I], J1 = Entry.K1[I], J2 = Entry.K2[I], J3 = Entry.K3[I];
				const double W0 = Entry.W0[I], W1 = Entry.W1[I], W2 = Entry.W2[I], W3 = Entry.W3[I];

				const double Dpx = CageDispSim[J0].X * W0 + CageDispSim[J1].X * W1 + CageDispSim[J2].X * W2 + CageDispSim[J3].X * W3;
				const double Dpy = CageDispSim[J0].Y * W0 + CageDispSim[J1].Y * W1 + CageDispSim[J2].Y * W2 + CageDispSim[J3].Y * W3;
				const double Dpz = CageDispSim[J0].Z * W0 + CageDispSim[J1].Z * W1 + CageDispSim[J2].Z * W2 + CageDispSim[J3].Z * W3;
				double Dmg = CageDmg[J0] * W0 + CageDmg[J1] * W1 + CageDmg[J2] * W2 + CageDmg[J3] * W3;
				double Scr = CageScrape[J0] * W0 + CageScrape[J1] * W1 + CageScrape[J2] * W2 + CageScrape[J3] * W3;

				double Px = Orig.X + Lx * Rel.X + Ux * Rel.Y + Fx * Rel.Z + Dpx;
				double Py = Orig.Y + Ly * Rel.X + Uy * Rel.Y + Fy * Rel.Z + Dpy;
				double Pz = Orig.Z + Lz * Rel.X + Uz * Rel.Y + Fz * Rel.Z + Dpz;

				if (Blend > 0.0 && DB.bValid)
				{
					const int32 Cell = DB.Cell[I];
					const double U = DB.U[I], V = DB.V[I];
					const int32 Stride = DB.Cols;
					const double Mix = (Entry.PartId == EPartId::FrontBumper)
						? Blend * FMath::Clamp((Rel.Z + RefOriginSim.Z - 1.65) / 0.48, 0.0, 1.0)
						: Blend;
					Px += Mix * (InterpolateGrid(DB.Dx, Cell, Stride, U, V) - Dpx);
					Py += Mix * (InterpolateGrid(DB.Dy, Cell, Stride, U, V) - Dpy);
					Pz += Mix * (InterpolateGrid(DB.Dz, Cell, Stride, U, V) - Dpz);
					Dmg = FMath::Max(Dmg, InterpolateGrid(DB.Damage, Cell, Stride, U, V));
					Scr = FMath::Max(Scr, InterpolateGrid(DB.Scrape, Cell, Stride, U, V));
					FoldAt(DB, I, Entry.PartId, Fold);
					Entry.LiveFold[I] = Mix * Fold.Crease;

					// Preserve factory powerdome stamping profile along deformed hood normal
					const double Profile = (Entry.PartId == EPartId::Hood)
						? (DB.H[I] - InterpolateGrid(DB.RestHeight, Cell, Stride, U, V)) : 0.0;
					const double Relief = Mix * (Fold.Height + Profile);
					Px += Fold.X * Relief - Ux * Mix * Profile;
					Py += Fold.Y * Relief - Uy * Mix * Profile;
					Pz += Fold.Z * Relief - Uz * Mix * Profile;
				}

				const FVector3d& RN = Entry.RestNorm[I];
				const FVector3d LiveN(
					Lx * RN.X + Ux * RN.Y + Fx * RN.Z,
					Ly * RN.X + Uy * RN.Y + Fy * RN.Z,
					Lz * RN.X + Uz * RN.Y + Fz * RN.Z);

				if (Dmg > MaxDamage) MaxDamage = Dmg;
				if (Dmg > 0.06)
				{
					const double DentStrength = FMath::Min(1.0, (Dmg - 0.06) * 1.4);
					const double Bv = Entry.BuckleVal[I] * DentStrength * Entry.BuckleAmp * (DB.bValid ? 0.32 : 1.0);
					Px += LiveN.X * Bv;
					Py += LiveN.Y * Bv;
					Pz += LiveN.Z * Bv;

					// Solid V8 Engine OBB clearance + continuous-tangent hood wrap (CarVisuals.js!)
					const double Edx = Px - OBB.Cx, Edy = Py - OBB.Cy, Edz = Pz - OBB.Cz;
					const double Ex = Edx * OBB.Lx + Edy * OBB.Ly + Edz * OBB.Lz;
					const double Ey = Edx * OBB.Ux + Edy * OBB.Uy + Edz * OBB.Uz;
					const double Ez = Edx * OBB.Fx + Edy * OBB.Fy + Edz * OBB.Fz;

					if (Entry.PartId == EPartId::Hood)
					{
						const double Angle = SmoothstepD(1.21, 2.04, Rel.Z + RefOriginSim.Z) * UE_DOUBLE_HALF_PI;
						const double Top = FMath::Cos(Angle), Nose = FMath::Sin(Angle);
						const double Ripple = (Blend > 0.0) ? Fold.Height * 0.65 : 0.0;
						const double Inset = (0.277 - Ey) * Top + (0.465 - Ez) * Nose - 0.075 * (Top + Nose - 1.0) + Ripple;
						const double Contact = 1.0 - SmoothstepD(0.45, 0.68, FMath::Abs(Ex));
						const double Push = 0.84 * FMath::Max(0.0, Inset) * Contact * FMath::Min(1.0, DentStrength * 6.0);
						Px += Push * (OBB.Ux * Top + OBB.Fx * Nose);
						Py += Push * (OBB.Uy * Top + OBB.Fy * Nose);
						Pz += Push * (OBB.Uz * Top + OBB.Fz * Nose);
					}
					else if (FMath::Abs(Ex) < OBB.Hx && FMath::Abs(Ey) < OBB.Hy && FMath::Abs(Ez) < OBB.Hz)
					{
						const double PenTop = OBB.Hy - Ey;
						const double PenFwd = OBB.Hz - Ez;
						const double PenSide = OBB.Hx - FMath::Abs(Ex);
						if (PenTop <= PenFwd * 1.35 && PenTop <= PenSide * 1.35 && Ey > -0.05)
						{
							Px += OBB.Ux * (PenTop + 0.015); Py += OBB.Uy * (PenTop + 0.015); Pz += OBB.Uz * (PenTop + 0.015);
						}
						else if (PenFwd <= PenSide)
						{
							Px += OBB.Fx * (PenFwd + 0.015); Py += OBB.Fy * (PenFwd + 0.015); Pz += OBB.Fz * (PenFwd + 0.015);
						}
						else
						{
							const double Sgn = (Ex >= 0.0) ? 1.0 : -1.0;
							Px += OBB.Lx * Sgn * (PenSide + 0.015); Py += OBB.Ly * Sgn * (PenSide + 0.015); Pz += OBB.Lz * Sgn * (PenSide + 0.015);
						}
					}

					// Wheel-arch clearance envelope
					FVector3d Pt(Px, Py, Pz);
					const bool bOverTread = (Entry.PartId == EPartId::FrontBumper) || (Rel.Z + RefOriginSim.Z > 1.67 && Rel.Y + RefOriginSim.Y < 0.66);
					ClearWheel(Pt, WheelL, bOverTread);
					ClearWheel(Pt, WheelR, bOverTread);
					Px = Pt.X; Py = Pt.Y; Pz = Pt.Z;
				}

				Entry.LivePosSim[I] = FVector3d(Px, Py, Pz);
				Entry.LiveNormSim[I] = LiveN.GetSafeNormal();
				Entry.LiveDmg[I] = Dmg;
				Entry.LiveScrape[I] = Scr;
			}
		}

		// Recompute crease shading normals from deformed triangles when damaged
		if (MaxDamage > 0.04 && !Entry.bIsGlass)
		{
			ShadeFolds(Entry);
		}
	}

	// 4. Keep detached loose panels rigidly supported above road/ramps/bumps
	if (WorldManager)
	{
		SupportLoosePanels(SkinnedEntries, SoftCar, WorldManager->PhysicsWorld);
	}

	// 5. Upload front meshes, jagged fractures, and two-sided PanelShell inner primer + cut thickness edges!
	const float Alpha = (MeshViewMode == EKineticMeshViewMode::XRay) ? 0.35f : 1.0f;
	const TArray<FProcMeshTangent> EmptyTan;
	for (FSkinnedBodyEntry& Entry : SkinnedEntries)
	{
		if (!Entry.bVisible) continue;

		const FSoftPart* PartState = (Entry.PartId != EPartId::Chassis) ? &SoftCar.Parts[static_cast<int32>(Entry.PartId)] : nullptr;
		const bool bHasCuts = (PartState && Entry.bIsPaint && PartState->Fractures.Num() > 0);

		if (bHasCuts || Entry.bHasFracturedTopology)
		{
			// If restoring from fractured -> intact, populate OutPosUE first
			if (!bHasCuts)
			{
				Entry.OutPosUE.SetNumUninitialized(Entry.BaseVertCount);
				Entry.OutNormUE.SetNumUninitialized(Entry.BaseVertCount);
				Entry.OutColors.SetNumUninitialized(Entry.BaseVertCount);
				for (int32 I = 0; I < Entry.BaseVertCount; ++I)
				{
					Entry.OutPosUE[I] = SimToUE(Entry.LivePosSim[I].X, Entry.LivePosSim[I].Y + Entry.LooseLiftYSim, Entry.LivePosSim[I].Z);
					Entry.OutNormUE[I] = SimDirToUE(Entry.LiveNormSim[I].X, Entry.LiveNormSim[I].Y, Entry.LiveNormSim[I].Z).GetSafeNormal();
					Entry.OutColors[I] = FLinearColor(
						FMath::Clamp(static_cast<float>(Entry.LiveDmg[I]), 0.f, 1.f),
						FMath::Clamp(static_cast<float>(Entry.LiveScrape[I]), 0.f, 1.f),
						FMath::Clamp(static_cast<float>(Entry.LiveFold[I] * 0.5 + 0.5), 0.f, 1.f),
						Alpha);
				}
			}
			const TArray<FPanelFracture> EmptyCuts;
			UpdateFractures(Entry, bHasCuts ? PartState->Fractures : EmptyCuts, SoftCar, BodyMesh);
		}
		else
		{
			for (int32 I = 0; I < Entry.BaseVertCount; ++I)
			{
				Entry.OutPosUE[I] = SimToUE(Entry.LivePosSim[I].X, Entry.LivePosSim[I].Y + Entry.LooseLiftYSim, Entry.LivePosSim[I].Z);
				Entry.OutNormUE[I] = SimDirToUE(Entry.LiveNormSim[I].X, Entry.LiveNormSim[I].Y, Entry.LiveNormSim[I].Z).GetSafeNormal();
				Entry.OutColors[I] = FLinearColor(
					FMath::Clamp(static_cast<float>(Entry.LiveDmg[I]), 0.f, 1.f),
					FMath::Clamp(static_cast<float>(Entry.LiveScrape[I]), 0.f, 1.f),
					FMath::Clamp(static_cast<float>(Entry.LiveFold[I] * 0.5 + 0.5), 0.f, 1.f),
					Alpha);
			}
			BodyMesh->UpdateMeshSection_LinearColor(
				Entry.FrontSectionIdx, Entry.OutPosUE, Entry.OutNormUE, Entry.BaseUVs, Entry.OutColors, EmptyTan);
		}

		// Two-sided sheet-metal shell (inner primer + extruded cut thickness edges) for painted panels
		if (PartState && Entry.bIsPaint)
		{
			UpdatePanelShell(Entry, BodyMesh, NextBodySectionIdx, InnerPrimerMID, CutMetalMID, PolymerMID);
		}
	}

	// 6. Smooth CarVisuals.js spiderweb windshield & rear glass fracture ramp (dt * 8.0)
	if (SoftCar.bWindshieldShattered)
	{
		WindshieldFractureBlend = FMath::Min(1.0f, WindshieldFractureBlend + DeltaSeconds * 8.0f);
	}
	if (SoftCar.bRearGlassShattered)
	{
		RearGlassFractureBlend = FMath::Min(1.0f, RearGlassFractureBlend + DeltaSeconds * 8.0f);
	}
	if (GlassMID) GlassMID->SetScalarParameterValue(TEXT("Fracture"), WindshieldFractureBlend);
	if (RearGlassMID) RearGlassMID->SetScalarParameterValue(TEXT("Fracture"), RearGlassFractureBlend);

	// 7. Evaluate 3-point headlamp lens cover deformation anchors
	if (SkinnedEntries.IsValidIndex(LampCoverEntryIdx))
	{
		EvaluateHeadlampCovers(HeadlampStates, SkinnedEntries[LampCoverEntryIdx].LivePosSim, B, RefOriginSim);
	}
}

void AKineticCarActor::UpdateWheelsAndMechanics(float DeltaSeconds)
{
	const FCarBasis& B = SoftCar.Basis;
	const FVector FwdUE = SimDirToUE(B.Forward.X, B.Forward.Y, B.Forward.Z).GetSafeNormal();
	const FVector RightUE = SimDirToUE(B.Right.X, B.Right.Y, B.Right.Z).GetSafeNormal();
	const FVector UpUE = SimDirToUE(B.Up.X, B.Up.Y, B.Up.Z).GetSafeNormal();
	const FQuat CarQuat = FMatrix(FwdUE, RightUE, UpUE, FVector::ZeroVector).ToQuat();

	for (int32 I = 0; I < 4 && I < SoftCar.Wheels.Num(); ++I)
	{
		const FSoftWheel& W = SoftCar.Wheels[I];
		const FSoftNode& Wn = SoftCar.Nodes[W.NodeIndex];
		const double Side = (I == 0 || I == 2) ? 1.0 : -1.0;

		if (WheelStates[I].bLastWorn != SoftCar.bWornTires)
		{
			BuildProfiledTire(WheelStates[I], Side, SoftCar.bWornTires, WheelMeshes[I], TireMID);
		}

		const double LoadSquash = (W.bGrounded && !W.bDetached) ? W.Compression * 0.045 : 0.0;
		const FVector PosUE = SimToUE(Wn.X, Wn.Y - LoadSquash * 0.28, Wn.Z);

		FQuat KnuckleQ;
		FQuat WheelQ;
		if (!W.bDetached)
		{
			// Exact UE right-hand sign parity: +SpinAngle rolls forward, -CamberBend tilts crushed top INWARD!
			const FQuat SteerQ(FVector::UpVector, -static_cast<float>(W.SteerAngle));
			const FQuat CamberQ(FVector::ForwardVector, -static_cast<float>(W.CamberBend));
			const FQuat SpinQ(FVector::RightVector, static_cast<float>(W.SpinAngle));
			KnuckleQ = CarQuat * SteerQ * CamberQ;
			WheelQ = KnuckleQ * SpinQ;
		}
		else
		{
			// Detached wheel free-tumbles along road matching CarVisuals.js!
			DetachedWheelSpin[I] += static_cast<float>(FMath::Sqrt(Wn.Vx * Wn.Vx + Wn.Vz * Wn.Vz)) * DeltaSeconds * 2.5f;
			DetachedWheelRoll[I] += DeltaSeconds * 1.4f * static_cast<float>(Side);
			KnuckleQ = CarQuat * FQuat(FVector::ForwardVector, -DetachedWheelRoll[I]);
			WheelQ = KnuckleQ * FQuat(FVector::RightVector, DetachedWheelSpin[I]);
		}

		// Non-spinning contact-patch flatten + vertical load squash (never squashes rim!) + barrel dent
		UpdateFlattenedTire(WheelStates[I], W, LoadSquash, WheelMeshes[I]);
		UpdateDentedRim(WheelStates[I], W, WheelMeshes[I]);

		WheelMeshes[I]->SetWorldLocationAndRotation(PosUE, WheelQ);
		WheelMeshes[I]->SetWorldScale3D(FVector::OneVector);

		if (CaliperMeshes.IsValidIndex(I))
		{
			CaliperMeshes[I]->SetWorldLocationAndRotation(PosUE, KnuckleQ);
			CaliperMeshes[I]->SetVisibility(!W.bDetached);
		}

		// Per-wheel thermal brake rotor glow (M_BrakeRotor_Master BrakeHeat parameter!)
		if (RotorMIDs.IsValidIndex(I) && RotorMIDs[I])
		{
			const float ThermalGlow = FMath::Pow(FMath::Clamp(static_cast<float>(W.BrakeHeat), 0.f, 1.f), 1.8f) * 3.2f;
			RotorMIDs[I]->SetScalarParameterValue(TEXT("BrakeHeat"), ThermalGlow);
		}
	}
}

void AKineticCarActor::UpdateAirbagsAndLights()
{
	const FCarBasis& B = SoftCar.Basis;
	const FVector3d RefPosSim = FVector3d(B.FloorPos.X, B.FloorPos.Y, B.FloorPos.Z)
		- FVector3d(B.Left.X, B.Left.Y, B.Left.Z) * RefOriginSim.X
		- FVector3d(B.Up.X, B.Up.Y, B.Up.Z) * RefOriginSim.Y
		- FVector3d(B.Forward.X, B.Forward.Y, B.Forward.Z) * RefOriginSim.Z;

	const FVector FwdUE = SimDirToUE(B.Forward.X, B.Forward.Y, B.Forward.Z).GetSafeNormal();
	const FVector RightUE = SimDirToUE(B.Right.X, B.Right.Y, B.Right.Z).GetSafeNormal();
	const FVector UpUE = SimDirToUE(B.Up.X, B.Up.Y, B.Up.Z).GetSafeNormal();
	const FQuat CarQuat = FMatrix(FwdUE, RightUE, UpUE, FVector::ZeroVector).ToQuat();

	if (SoftCar.bAirbagsDeployed && MeshViewMode == EKineticMeshViewMode::Normal)
	{
		const float Age = FMath::Max(0.f, static_cast<float>(SoftCar.ElapsedTime - SoftCar.AirbagDeployTime));
		const float Inflate = FMath::Clamp(Age / 0.055f, 0.25f, 1.0f);
		AirbagMesh->SetVisibility(true);
		AirbagMesh->SetWorldLocationAndRotation(SimToUE(RefPosSim.X, RefPosSim.Y, RefPosSim.Z), CarQuat);
		AirbagMesh->SetWorldScale3D(FVector(Inflate));
	}
	else
	{
		AirbagMesh->SetVisibility(false);
	}

	// Headlights follow live deformed cover anchor offset and require < 35mm distortion AND front integrity >= 0.76 (Headlamps.js!)
	const bool bFrontIntact = (SoftCar.GetZoneIntegrity(EZoneType::Front) >= 0.76);
	const bool bLeftOn = !SoftCar.bHeadlightLeftBroken && bFrontIntact && HeadlampStates[0].bIntactCover;
	const bool bRightOn = !SoftCar.bHeadlightRightBroken && bFrontIntact && HeadlampStates[1].bIntactCover;

	const FVector3d HLSim = RefPosSim
		+ FVector3d(B.Left) * (0.61 + HeadlampStates[0].LiveOffsetSim.X)
		+ FVector3d(B.Up) * (0.65 + HeadlampStates[0].LiveOffsetSim.Y)
		+ FVector3d(B.Forward) * (2.08 + HeadlampStates[0].LiveOffsetSim.Z);
	const FVector3d HRSim = RefPosSim
		+ FVector3d(B.Left) * (-0.61 + HeadlampStates[1].LiveOffsetSim.X)
		+ FVector3d(B.Up) * (0.65 + HeadlampStates[1].LiveOffsetSim.Y)
		+ FVector3d(B.Forward) * (2.08 + HeadlampStates[1].LiveOffsetSim.Z);
	HeadlightLeft->SetWorldLocationAndRotation(SimToUE(HLSim.X, HLSim.Y, HLSim.Z), CarQuat);
	HeadlightRight->SetWorldLocationAndRotation(SimToUE(HRSim.X, HRSim.Y, HRSim.Z), CarQuat);
	HeadlightLeft->SetVisibility(bLeftOn);
	HeadlightRight->SetVisibility(bRightOn);

	// Ground contact shadow directly beneath BMW E92 footprint
	if (ContactShadowMesh)
	{
		const double Gh = WorldManager ? WorldManager->PhysicsWorld.GetGroundHeight(B.Pos.X, B.Pos.Z) : 0.0;
		const FVector ShadowPosUE = SimToUE(B.Pos.X, Gh + 0.011, B.Pos.Z);
		const float YawDeg = FMath::RadiansToDegrees(FMath::Atan2(FwdUE.Y, FwdUE.X));
		ContactShadowMesh->SetWorldLocationAndRotation(ShadowPosUE, FRotator(0.f, YawDeg, 0.f));
		ContactShadowMesh->SetVisibility(MeshViewMode != EKineticMeshViewMode::SkeletonOnly);
	}
}

void AKineticCarActor::UpdateCamera(float DeltaSeconds)
{
	const FCarBasis& B = SoftCar.Basis;
	const FVector CarPosUE = SimToUE(B.Pos);
	const FVector CarFwdUE = SimDirToUE(B.Forward.X, B.Forward.Y, B.Forward.Z).GetSafeNormal();
	const FVector CarRightUE = SimDirToUE(B.Right.X, B.Right.Y, B.Right.Z).GetSafeNormal();
	const FVector CarUpUE = SimDirToUE(B.Up.X, B.Up.Y, B.Up.Z).GetSafeNormal();

	const float Alpha = FMath::Clamp(DeltaSeconds * 8.f, 0.05f, 1.f);
	if (SmoothedCamFocusUE.IsNearlyZero()) SmoothedCamFocusUE = CarPosUE;
	SmoothedCamFocusUE = FMath::Lerp(SmoothedCamFocusUE, CarPosUE, Alpha);
	SmoothedCamFwdUE = FMath::Lerp(SmoothedCamFwdUE, FVector(CarFwdUE.X, CarFwdUE.Y, 0.f).GetSafeNormal(), Alpha * 0.7f).GetSafeNormal();
	if (SmoothedCamFwdUE.IsNearlyZero()) SmoothedCamFwdUE = FVector::ForwardVector;

	switch (CameraMode)
	{
	case EKineticCameraMode::Chase:
	{
		CameraBoom->SetWorldLocation(SmoothedCamFocusUE + FVector(0.f, 0.f, 115.f));
		CameraBoom->SetWorldRotation(FRotator(-15.f, SmoothedCamFwdUE.Rotation().Yaw, 0.f));
		CameraBoom->TargetArmLength = 640.f;
		CameraComp->FieldOfView = 54.f;
		break;
	}
	case EKineticCameraMode::Hood:
	{
		CameraBoom->SetWorldLocation(CarPosUE + CarFwdUE * 42.f + CarUpUE * 62.f);
		CameraBoom->SetWorldRotation(CarFwdUE.Rotation());
		CameraBoom->TargetArmLength = 0.f;
		CameraComp->FieldOfView = 68.f;
		break;
	}
	case EKineticCameraMode::SideCrash:
	{
		const FVector Target = CarPosUE + CarFwdUE * 65.f + FVector(0.f, 0.f, 20.f);
		CameraBoom->SetWorldLocation(Target);
		const FVector SideDir = FVector(-CarRightUE.X, -CarRightUE.Y, 0.f).GetSafeNormal();
		CameraBoom->SetWorldRotation(FRotator(-6.f, (-SideDir).Rotation().Yaw, 0.f));
		CameraBoom->TargetArmLength = 490.f;
		CameraComp->FieldOfView = 44.f;
		break;
	}
	case EKineticCameraMode::Orbit:
	{
		CameraBoom->SetWorldLocation(SmoothedCamFocusUE + FVector(0.f, 0.f, 25.f));
		CameraBoom->SetWorldRotation(FRotator(OrbitPitchDeg, OrbitYawDeg, 0.f));
		CameraBoom->TargetArmLength = OrbitDistanceCm;
		CameraComp->FieldOfView = 46.f;
		break;
	}
	}
}

void AKineticCarActor::DrawSoftBodyDebugSkeleton()
{
	UWorld* W = GetWorld();
	if (!W) return;

	for (const FSoftBeam& Bm : SoftCar.Beams)
	{
		const FSoftNode& A = SoftCar.Nodes[Bm.A];
		const FSoftNode& B = SoftCar.Nodes[Bm.B];
		const FVector PA = SimToUE(A.X, A.Y, A.Z);
		const FVector PB = SimToUE(B.X, B.Y, B.Z);

		FColor Col = FColor(45, 212, 191);
		float Thickness = 1.6f;

		if (Bm.bBroken) { Col = FColor(236, 72, 153); Thickness = 0.8f; }
		else if (Bm.Zone == EZoneType::Engine) { Col = FColor(248, 250, 252); Thickness = 2.6f; }
		else if (Bm.bIsStrut) { Col = FColor(250, 204, 21); Thickness = 3.0f; }
		else if (Bm.DeformRatio > 0.04 || Bm.Stress > 0.25)
		{
			const float T = FMath::Clamp(static_cast<float>(FMath::Max(Bm.DeformRatio * 1.6, Bm.Stress)), 0.f, 1.f);
			Col = FLinearColor::LerpUsingHSV(FLinearColor(0.2f, 0.9f, 0.5f), FLinearColor(1.0f, 0.12f, 0.08f), T).ToFColor(true);
			Thickness = 2.4f;
		}
		DrawDebugLine(W, PA, PB, Col, false, -1.f, 0, Thickness);
	}

	for (const FSoftNode& N : SoftCar.Nodes)
	{
		const FVector P = SimToUE(N.X, N.Y, N.Z);
		const FColor Col = N.bIsWheel ? FColor(56, 189, 248) : (N.DamageAccum > 0.2 ? FColor(239, 68, 68) : FColor(226, 232, 240));
		DrawDebugPoint(W, P, N.bIsWheel ? 10.f : 6.f, Col, false, -1.f);
	}
}
