#include "KineticVFXComponent.h"
#include "Physics/KineticSoftBodyCar.h"
#include "Physics/KineticPhysicsWorld.h"
#include "Components/PointLightComponent.h"
#include "ProceduralMeshComponent.h"

using namespace KineticSim;

UKineticVFXComponent::UKineticVFXComponent()
{
	PrimaryComponentTick.bCanEverTick = false;
}

void UKineticVFXComponent::InitializeVFX(AActor* OwnerActor)
{
	if (!OwnerActor) return;

	Sparks.SetNum(MaxSparks);
	Clouds.SetNum(MaxClouds);
	Drops.SetNum(MaxDrops);
	Debris.SetNum(MaxDebris);
	GlassDebris.SetNum(MaxGlassDebris);

	UMaterialInterface* FallbackMat = LoadObject<UMaterialInterface>(nullptr, TEXT("/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial"));
	SmokeMat      = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Materials/M_VFX_VolumetricSmoke.M_VFX_VolumetricSmoke"));
	SparkMat      = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Materials/M_VFX_HDRSpark.M_VFX_HDRSpark"));
	PuddleMat     = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Materials/M_VFX_CoolantPuddle.M_VFX_CoolantPuddle"));
	SkidMat       = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Materials/M_VFX_Skidmark.M_VFX_Skidmark"));
	GlassShardMat = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Materials/M_VFX_GlassShard.M_VFX_GlassShard"));
	DebrisMat     = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Materials/M_Honeycomb_Master.M_Honeycomb_Master"));
	WaterDropMat  = GlassShardMat ? GlassShardMat.Get() : FallbackMat;

	if (!SmokeMat)      SmokeMat = FallbackMat;
	if (!SparkMat)      SparkMat = FallbackMat;
	if (!PuddleMat)     PuddleMat = FallbackMat;
	if (!SkidMat)       SkidMat = FallbackMat;
	if (!GlassShardMat) GlassShardMat = FallbackMat;
	if (!DebrisMat)     DebrisMat = FallbackMat;

	auto MakeProcComp = [&](const TCHAR* Name, bool bCastShadow) -> UProceduralMeshComponent*
	{
		UProceduralMeshComponent* C = NewObject<UProceduralMeshComponent>(OwnerActor, Name);
		C->RegisterComponent();
		C->AttachToComponent(this, FAttachmentTransformRules::KeepWorldTransform);
		C->SetUsingAbsoluteLocation(true);
		C->SetUsingAbsoluteRotation(true);
		C->SetWorldLocationAndRotation(FVector::ZeroVector, FRotator::ZeroRotator);
		C->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		C->bUseAsyncCooking = false;
		C->SetCastShadow(bCastShadow);
		return C;
	};

	SparkMesh         = MakeProcComp(TEXT("VFX_SparkMesh"), false);
	CloudMesh         = MakeProcComp(TEXT("VFX_CloudMesh"), false);
	WaterDropMesh     = MakeProcComp(TEXT("VFX_WaterDropMesh"), false);
	DebrisMesh        = MakeProcComp(TEXT("VFX_DebrisMesh"), true);
	GlassDebrisMesh   = MakeProcComp(TEXT("VFX_GlassDebrisMesh"), false);
	CoolantPuddleMesh = MakeProcComp(TEXT("VFX_CoolantPuddleMesh"), false);
	SkidmarkMesh      = MakeProcComp(TEXT("VFX_SkidmarkMesh"), false);

	// 1. Dynamic Lumen Impact Spark Flash Light (amber-gold flickering candela burst)
	ImpactFlashLight = NewObject<UPointLightComponent>(OwnerActor, TEXT("VFX_ImpactFlashLight"));
	ImpactFlashLight->RegisterComponent();
	ImpactFlashLight->AttachToComponent(this, FAttachmentTransformRules::KeepWorldTransform);
	ImpactFlashLight->SetUsingAbsoluteLocation(true);
	ImpactFlashLight->SetUsingAbsoluteRotation(true);
	ImpactFlashLight->SetMobility(EComponentMobility::Movable);
	ImpactFlashLight->SetIntensityUnits(ELightUnits::Candelas);
	ImpactFlashLight->SetIntensity(0.f);
	ImpactFlashLight->SetAttenuationRadius(650.f);
	ImpactFlashLight->SetSourceRadius(14.f);
	ImpactFlashLight->SetSoftSourceRadius(24.f);
	ImpactFlashLight->bUseTemperature = true;
	ImpactFlashLight->SetTemperature(2600.f);
	ImpactFlashLight->SetLightColor(FLinearColor(1.0f, 0.74f, 0.34f), true);
	ImpactFlashLight->SetCastShadows(false);
	ImpactFlashLight->SetVisibility(false);

	// 2. Dynamic Red Brake-Light Glow Light (soft crimson asphalt illumination behind taillights)
	BrakeGlowLight = NewObject<UPointLightComponent>(OwnerActor, TEXT("VFX_BrakeGlowLight"));
	BrakeGlowLight->RegisterComponent();
	BrakeGlowLight->AttachToComponent(this, FAttachmentTransformRules::KeepWorldTransform);
	BrakeGlowLight->SetUsingAbsoluteLocation(true);
	BrakeGlowLight->SetUsingAbsoluteRotation(true);
	BrakeGlowLight->SetMobility(EComponentMobility::Movable);
	BrakeGlowLight->SetIntensityUnits(ELightUnits::Candelas);
	BrakeGlowLight->SetIntensity(0.f);
	BrakeGlowLight->SetAttenuationRadius(420.f);
	BrakeGlowLight->SetSourceRadius(36.f);
	BrakeGlowLight->SetSoftSourceRadius(44.f);
	BrakeGlowLight->bUseTemperature = false;
	BrakeGlowLight->SetLightColor(FLinearColor(1.0f, 0.04f, 0.02f), true);
	BrakeGlowLight->SetCastShadows(false);
	BrakeGlowLight->SetVisibility(false);

	// Pre-allocate skidmark buffer
	SkidVerts.Init(FVector(0, 0, -5000), MaxSkidQuads * 4);
	SkidNorms.Init(FVector::UpVector, MaxSkidQuads * 4);
	SkidUVs.SetNumUninitialized(MaxSkidQuads * 4);
	SkidColors.Init(FLinearColor(0.03f, 0.032f, 0.038f, 0.68f), MaxSkidQuads * 4);
	SkidTris.Reset(MaxSkidQuads * 6);
	for (int32 I = 0; I < MaxSkidQuads; ++I)
	{
		const int32 B = I * 4;
		SkidUVs[B + 0] = FVector2D(0, 0);
		SkidUVs[B + 1] = FVector2D(1, 0);
		SkidUVs[B + 2] = FVector2D(1, 1);
		SkidUVs[B + 3] = FVector2D(0, 1);
		SkidTris.Add(B + 0); SkidTris.Add(B + 2); SkidTris.Add(B + 1);
		SkidTris.Add(B + 0); SkidTris.Add(B + 3); SkidTris.Add(B + 2);
	}

	BuildPuddleQuad();
	ClearAll();
}

void UKineticVFXComponent::BuildPuddleQuad()
{
	if (!CoolantPuddleMesh) return;
	TArray<FVector> V = {
		FVector(-118.f, -118.f, 0.f),
		FVector( 118.f, -118.f, 0.f),
		FVector( 118.f,  118.f, 0.f),
		FVector(-118.f,  118.f, 0.f)
	};
	TArray<int32> T = { 0, 2, 1, 0, 3, 2 };
	TArray<FVector> N = { FVector::UpVector, FVector::UpVector, FVector::UpVector, FVector::UpVector };
	TArray<FVector2D> UV = { FVector2D(0, 0), FVector2D(1, 0), FVector2D(1, 1), FVector2D(0, 1) };
	TArray<FLinearColor> C = { FLinearColor::White, FLinearColor::White, FLinearColor::White, FLinearColor::White };
	TArray<FProcMeshTangent> EmptyTan;
	CoolantPuddleMesh->CreateMeshSection_LinearColor(0, V, T, N, UV, C, EmptyTan, false);
	if (PuddleMat) CoolantPuddleMesh->SetMaterial(0, PuddleMat);
	CoolantPuddleMesh->SetVisibility(false);
}

void UKineticVFXComponent::ClearAll()
{
	for (FSparkParticle& S : Sparks) S.bActive = false;
	for (FCloudParticle& C : Clouds) C.bActive = false;
	for (FWaterDrop& D : Drops) D.bActive = false;
	for (FDebrisShard& D : Debris) { D.bActive = false; D.bSettled = false; }
	for (FDebrisShard& D : GlassDebris) { D.bActive = false; D.bSettled = false; }
	DebrisCursor = 0;
	GlassDebrisCursor = 0;

	SimVFXTime = 0.0;
	ImpactFlashTimer = 0.0;
	ImpactFlashPeakIntensity = 0.0;
	if (ImpactFlashLight)
	{
		ImpactFlashLight->SetIntensity(0.f);
		ImpactFlashLight->SetVisibility(false);
	}
	if (BrakeGlowLight)
	{
		BrakeGlowLight->SetIntensity(0.f);
		BrakeGlowLight->SetVisibility(false);
	}

	bPuddleAnchored = false;
	PuddleRadius = 0.0;
	if (CoolantPuddleMesh) CoolantPuddleMesh->SetVisibility(false);

	for (int32 I = 0; I < 4; ++I) bHasPrevWheel[I] = false;
	SkidCursor = 0;
	for (FVector& V : SkidVerts) V = FVector(0, 0, -5000);
	bSkidDirty = true;

	if (SparkMesh) SparkMesh->ClearAllMeshSections();
	if (CloudMesh) CloudMesh->ClearAllMeshSections();
	if (WaterDropMesh) WaterDropMesh->ClearAllMeshSections();
	if (DebrisMesh) DebrisMesh->ClearAllMeshSections();
	if (GlassDebrisMesh) GlassDebrisMesh->ClearAllMeshSections();
	bSparkMeshCreated = bCloudMeshCreated = bDropMeshCreated = bDebrisMeshCreated = bGlassMeshCreated = false;
}

void UKineticVFXComponent::EmitSparkBurst(const FVector3d& SimPos, double Intensity, int32 Count, double BaseVx, double BaseVz, bool bIsScrape)
{
	// Trigger balanced dynamic Lumen amber-gold spark flash pulse on strong impacts/scrapes
	if (Intensity > 0.25 && ImpactFlashLight)
	{
		const double NormInt = FMath::Clamp((Intensity - 0.25) / 0.75, 0.18, 1.0);
		const double TargetPeak = (bIsScrape ? 9500.0 : 22000.0) * NormInt;
		if (TargetPeak >= ImpactFlashPeakIntensity * 0.50 || ImpactFlashTimer <= 0.025)
		{
			ImpactFlashPosUE = SimToUE(SimPos.X, FMath::Max(0.16, SimPos.Y + 0.14), SimPos.Z);
			ImpactFlashPeakIntensity = FMath::Clamp(FMath::Max(TargetPeak, ImpactFlashPeakIntensity * 0.65), 4000.0, 24000.0);
			ImpactFlashDuration = bIsScrape ? 0.088 : 0.112;
			ImpactFlashTimer = ImpactFlashDuration;
			ImpactFlashLight->SetWorldLocation(ImpactFlashPosUE);
			ImpactFlashLight->SetTemperature(2600.f);
			ImpactFlashLight->SetAttenuationRadius(520.f);
			ImpactFlashLight->SetIntensity(static_cast<float>(ImpactFlashPeakIntensity));
			ImpactFlashLight->SetVisibility(true);
		}
	}

	int32 Spawned = 0;
	const double BaseSpd = FMath::Sqrt(BaseVx * BaseVx + BaseVz * BaseVz);
	const int32 TotalToSpawn = bIsScrape ? Count : FMath::Min(Count + FMath::CeilToInt(Count * 0.28), 96);

	for (int32 I = 0; I < MaxSparks && Spawned < TotalToSpawn; ++I)
	{
		FSparkParticle& S = Sparks[I];
		if (S.bActive) continue;

		const bool bEmber = (!bIsScrape && Spawned >= Count);
		S.bActive = true;
		S.bHasSplit = bEmber;
		S.bIsEmber = bEmber;
		S.Pos.X = SimPos.X + FMath::FRandRange(-0.12f, 0.12f);
		S.Pos.Y = FMath::Max(0.035, SimPos.Y + FMath::FRandRange(0.f, bIsScrape ? 0.07f : 0.16f));
		S.Pos.Z = SimPos.Z + FMath::FRandRange(-0.12f, 0.12f);

		if (bEmber)
		{
			// Secondary lingering hot amber/crimson ember shower
			const double Spd = FMath::FRandRange(1.8f, 7.2f) * (0.45 + Intensity * 0.55);
			const double Ang = FMath::FRandRange(0.f, UE_TWO_PI);
			S.Vel.X = BaseVx * 0.18 + FMath::Cos(Ang) * Spd;
			S.Vel.Y = 1.6 + FMath::FRandRange(0.f, 4.4f) * Intensity;
			S.Vel.Z = BaseVz * 0.18 + FMath::Sin(Ang) * Spd;
			S.MaxLife = FMath::FRandRange(0.45f, 0.96f);
			S.Thickness = FMath::FRandRange(0.015f, 0.026f);
		}
		else if (bIsScrape)
		{
			const double BackX = BaseSpd > 0.8 ? -BaseVx / BaseSpd : FMath::FRandRange(-0.5f, 0.5f);
			const double BackZ = BaseSpd > 0.8 ? -BaseVz / BaseSpd : FMath::FRandRange(-0.5f, 0.5f);
			const double EjectSpd = FMath::FRandRange(6.2f, 18.0f) * (0.55 + Intensity * 0.65);
			const double Spread = FMath::FRandRange(-0.34f, 0.34f);
			const double DirX = BackX * FMath::Cos(Spread) - BackZ * FMath::Sin(Spread);
			const double DirZ = BackX * FMath::Sin(Spread) + BackZ * FMath::Cos(Spread);
			S.Vel.X = BaseVx * 0.22 + DirX * EjectSpd;
			S.Vel.Y = 0.24 + FMath::FRandRange(0.f, 1.45f) * FMath::Min(1.15, Intensity);
			S.Vel.Z = BaseVz * 0.22 + DirZ * EjectSpd;
			S.MaxLife = FMath::FRandRange(0.24f, 0.56f);
			S.Thickness = FMath::FRandRange(0.016f, 0.029f);
		}
		else
		{
			const double Spd = FMath::FRandRange(5.6f, 20.5f) * (0.52 + Intensity * 0.68);
			const double Ang = FMath::FRandRange(0.f, UE_TWO_PI);
			S.Vel.X = BaseVx * 0.25 + FMath::Cos(Ang) * Spd;
			S.Vel.Y = 1.25 + FMath::FRandRange(0.f, 5.2f) * Intensity;
			S.Vel.Z = BaseVz * 0.25 + FMath::Sin(Ang) * Spd;
			S.MaxLife = FMath::FRandRange(0.28f, 0.68f);
			S.Thickness = FMath::FRandRange(0.020f, 0.036f);
		}
		S.Life = S.MaxLife;
		++Spawned;
	}
}

void UKineticVFXComponent::SpawnSecondaryBounceSpark(const FVector3d& Pos, const FVector3d& Vel)
{
	int32 Spawned = 0;
	const int32 FragCount = 2;
	for (int32 I = 0; I < MaxSparks && Spawned < FragCount; ++I)
	{
		FSparkParticle& S = Sparks[I];
		if (S.bActive) continue;
		S.bActive = true;
		S.bHasSplit = true;
		S.bIsEmber = (Spawned == 1);
		S.Pos = Pos;
		S.Vel.X = Vel.X * FMath::FRandRange(0.48f, 0.88f) + FMath::FRandRange(-2.2f, 2.2f);
		S.Vel.Y = FMath::Abs(Vel.Y) * FMath::FRandRange(0.32f, 0.76f) + FMath::FRandRange(0.45f, 1.35f);
		S.Vel.Z = Vel.Z * FMath::FRandRange(0.48f, 0.88f) + FMath::FRandRange(-2.2f, 2.2f);
		S.MaxLife = S.bIsEmber ? FMath::FRandRange(0.22f, 0.42f) : FMath::FRandRange(0.14f, 0.30f);
		S.Life = S.MaxLife;
		S.Thickness = S.bIsEmber ? 0.014 : 0.013;
		++Spawned;
	}
}

void UKineticVFXComponent::EmitCloud(
	const FVector3d& SimPos,
	const FVector3d& SimVel,
	double Life,
	double SizeStart,
	double SizeEnd,
	const FLinearColor& Color,
	double MaxOpacity,
	double Buoyancy,
	double Drag,
	double CurlAmp)
{
	for (int32 I = 0; I < MaxClouds; ++I)
	{
		FCloudParticle& C = Clouds[I];
		if (C.bActive) continue;
		C.bActive = true;
		C.Pos = SimPos;
		C.Vel = SimVel;
		C.MaxLife = Life;
		C.Life = Life;
		C.SizeStart = SizeStart;
		C.SizeEnd = SizeEnd;
		C.Rot = FMath::FRandRange(0.f, UE_TWO_PI);
		C.VRot = FMath::FRandRange(-0.92f, 0.92f);
		C.Color = Color;
		C.MaxOpacity = MaxOpacity;
		C.Buoyancy = Buoyancy;
		C.Drag = Drag;
		C.CurlAmp = CurlAmp;
		C.CurlPhase = FMath::FRandRange(0.f, UE_TWO_PI);
		return;
	}
}

void UKineticVFXComponent::EmitWaterSplash(const FVector3d& SimPos, double Vx, double Vy, double Vz, int32 Count)
{
	int32 Spawned = 0;
	for (int32 I = 0; I < MaxDrops && Spawned < Count; ++I)
	{
		FWaterDrop& D = Drops[I];
		if (D.bActive) continue;
		D.bActive = true;
		D.Pos = FVector3d(SimPos.X + FMath::FRandRange(-0.11f, 0.11f), SimPos.Y + 0.08, SimPos.Z + FMath::FRandRange(-0.11f, 0.11f));
		D.Vel = FVector3d(Vx * 0.35 + FMath::FRandRange(-2.1f, 2.1f), Vy + FMath::FRandRange(0.f, 2.8f), Vz * 0.35 + FMath::FRandRange(-2.1f, 2.1f));
		D.MaxLife = FMath::FRandRange(0.38f, 0.70f);
		D.Life = D.MaxLife;
		D.Scale = FMath::FRandRange(0.75f, 1.6f);
		++Spawned;
	}
}

void UKineticVFXComponent::EmitDebrisBurst(const FVector3d& SimPos, double Intensity, const FName& Kind, double BaseVx, double BaseVz)
{
	const bool bIsTempered = (Kind == TEXT("temperedGlass"));
	const bool bIsGlass = bIsTempered || (Kind == TEXT("glass"));

	if (bIsGlass)
	{
		const int32 Count = bIsTempered ? 54 : 26;
		for (int32 K = 0; K < Count; ++K)
		{
			FDebrisShard& D = GlassDebris[GlassDebrisCursor];
			GlassDebrisCursor = (GlassDebrisCursor + 1) % MaxGlassDebris;
			D.bActive = true;
			D.bSettled = false;
			D.Pos = FVector3d(
				SimPos.X + FMath::FRandRange(-0.26f, 0.26f),
				SimPos.Y + FMath::FRandRange(-0.14f, 0.18f),
				SimPos.Z + FMath::FRandRange(-0.34f, 0.34f));
			const double Spd = bIsTempered ? FMath::FRandRange(2.2f, 8.4f) : FMath::FRandRange(3.2f, 11.8f);
			const double Ang = FMath::FRandRange(0.f, UE_TWO_PI);
			D.Vel = FVector3d(BaseVx * 0.42 + FMath::Cos(Ang) * Spd, 0.85 + FMath::FRandRange(0.f, 4.4f), BaseVz * 0.42 + FMath::Sin(Ang) * Spd);
			D.Rot = FRotator(FMath::FRandRange(0.f, 360.f), FMath::FRandRange(0.f, 360.f), FMath::FRandRange(0.f, 360.f));
			D.AngVel = FVector3d(FMath::FRandRange(-640.f, 640.f), FMath::FRandRange(-640.f, 640.f), FMath::FRandRange(-640.f, 640.f));
			const double S = bIsTempered ? FMath::FRandRange(0.015f, 0.030f) : FMath::FRandRange(0.024f, 0.064f);
			D.Scale = FVector3d(S, S * 0.48, S * FMath::FRandRange(0.75f, 1.30f));
			const float TintRoll = FMath::FRand();
			if (TintRoll < 0.50f)      D.Color = FLinearColor(0.88f, 0.96f, 1.0f, 0.84f);
			else if (TintRoll < 0.82f) D.Color = FLinearColor(0.72f, 0.90f, 0.96f, 0.80f);
			else                       D.Color = FLinearColor(0.95f, 0.99f, 1.0f, 0.88f);
			D.BendAmount = 0.0f;
			D.TwistAmount = 0.0f;
		}
		return;
	}

	const int32 Count = FMath::Clamp(FMath::CeilToInt(14.0 * Intensity), 5, 28);
	for (int32 K = 0; K < Count; ++K)
	{
		FDebrisShard& D = Debris[DebrisCursor];
		DebrisCursor = (DebrisCursor + 1) % MaxDebris;
		D.bActive = true;
		D.bSettled = false;
		D.Pos = FVector3d(
			SimPos.X + FMath::FRandRange(-0.36f, 0.36f),
			SimPos.Y + FMath::FRandRange(0.02f, 0.46f),
			SimPos.Z + FMath::FRandRange(-0.32f, 0.32f));
		const double Spd = FMath::FRandRange(3.6f, 13.0f) * FMath::Max(0.4, Intensity);
		const double Ang = FMath::FRandRange(0.f, UE_TWO_PI);
		D.Vel = FVector3d(BaseVx * 0.32 + FMath::Cos(Ang) * Spd, 1.9 + FMath::FRandRange(0.f, 5.4f) * Intensity, BaseVz * 0.32 + FMath::Sin(Ang) * Spd);
		D.Rot = FRotator(FMath::FRandRange(0.f, 360.f), FMath::FRandRange(0.f, 360.f), FMath::FRandRange(0.f, 360.f));
		D.AngVel = FVector3d(FMath::FRandRange(-560.f, 560.f), FMath::FRandRange(-560.f, 560.f), FMath::FRandRange(-560.f, 560.f));
		D.BendAmount = FMath::FRandRange(0.35f, 1.15f);
		D.TwistAmount = FMath::FRandRange(-0.95f, 0.95f);

		const float Roll = FMath::FRand();
		if (Roll < 0.40f)
		{
			// BMW M3 GTS Fire Orange twisted sheet-metal splinter
			D.Scale = FVector3d(FMath::FRandRange(0.045f, 0.13f), FMath::FRandRange(0.010f, 0.018f), FMath::FRandRange(0.028f, 0.085f));
			D.Color = FLinearColor(0.88f, 0.20f, 0.02f, 1.0f);
		}
		else if (Roll < 0.78f)
		{
			// Black ABS bumper / kidney grille / carbon splitter splinter
			D.Scale = FVector3d(FMath::FRandRange(0.060f, 0.17f), FMath::FRandRange(0.014f, 0.024f), FMath::FRandRange(0.022f, 0.058f));
			D.Color = FLinearColor(0.05f, 0.055f, 0.07f, 1.0f);
		}
		else
		{
			// Brushed aluminum crash-rail / radiator fin fragment
			D.Scale = FVector3d(FMath::FRandRange(0.032f, 0.072f), FMath::FRandRange(0.012f, 0.022f), FMath::FRandRange(0.022f, 0.050f));
			D.Color = FLinearColor(0.72f, 0.76f, 0.82f, 1.0f);
		}
	}

	// Kick up rich warm concrete/asphalt impact dust clouds on significant collisions
	if (Intensity > 0.30)
	{
		const int32 DustCount = FMath::Clamp(FMath::CeilToInt(Intensity * 6.0), 2, 7);
		for (int32 K = 0; K < DustCount; ++K)
		{
			const double Ang = FMath::FRandRange(0.f, UE_TWO_PI);
			const double OutSpd = FMath::FRandRange(1.2f, 3.8f) * Intensity;
			const bool bWarmConcrete = (K % 2 == 0);
			EmitCloud(
				FVector3d(
					SimPos.X + FMath::FRandRange(-0.32f, 0.32f),
					FMath::Max(0.14, SimPos.Y + FMath::FRandRange(-0.08f, 0.24f)),
					SimPos.Z + FMath::FRandRange(-0.32f, 0.32f)),
				FVector3d(
					BaseVx * 0.16 + FMath::Cos(Ang) * OutSpd,
					0.45 + FMath::FRandRange(0.f, 1.45f) * Intensity,
					BaseVz * 0.16 + FMath::Sin(Ang) * OutSpd),
				FMath::FRandRange(1.1f, 2.0f),
				0.26, 1.65 + Intensity * 0.45,
				bWarmConcrete ? FLinearColor(0.68f, 0.64f, 0.58f, 1.f) : FLinearColor(0.46f, 0.45f, 0.44f, 1.f),
				FMath::Min(0.46, 0.26 + Intensity * 0.20),
				0.32, 1.75, 0.55);
		}
	}
}

void UKineticVFXComponent::EmitWheelFX(int32 WheelIdx, const FSoftWheel& W, const FKineticSoftBodyCar& Car, const FKineticPhysicsWorld& World)
{
	if (WheelIdx < 0 || WheelIdx >= 4) return;
	const FSoftNode& Wn = Car.Nodes[W.NodeIndex];
	const double GroundY = World.GetGroundHeight(Wn.X, Wn.Z) + 0.022;

	// 1. Skidmarks & billowing tire burnout smoke
	if (W.bGrounded && !W.bDetached && W.SkidIntensity > 0.22)
	{
		const FVector3d Cur(Wn.X, GroundY, Wn.Z);
		if (bHasPrevWheel[WheelIdx])
		{
			const FVector3d Prev = PrevWheelGroundSim[WheelIdx];
			const double Dx = Cur.X - Prev.X, Dz = Cur.Z - Prev.Z;
			const double SegLen = FMath::Sqrt(Dx * Dx + Dz * Dz);
			if (SegLen > 0.13 && SegLen < 2.2)
			{
				const double Nx = (-Dz / SegLen) * 0.135;
				const double Nz = (Dx / SegLen) * 0.135;
				const int32 Base = SkidCursor * 4;
				SkidVerts[Base + 0] = SimToUE(Prev.X - Nx, Prev.Y, Prev.Z - Nz);
				SkidVerts[Base + 1] = SimToUE(Prev.X + Nx, Prev.Y, Prev.Z + Nz);
				SkidVerts[Base + 2] = SimToUE(Cur.X + Nx,  Cur.Y,  Cur.Z + Nz);
				SkidVerts[Base + 3] = SimToUE(Cur.X - Nx,  Cur.Y,  Cur.Z - Nz);
				SkidCursor = (SkidCursor + 1) % MaxSkidQuads;
				bSkidDirty = true;
				PrevWheelGroundSim[WheelIdx] = Cur;
			}
		}
		else
		{
			PrevWheelGroundSim[WheelIdx] = Cur;
			bHasPrevWheel[WheelIdx] = true;
		}

		if (FMath::FRand() < W.SkidIntensity * 0.68)
		{
			const bool bGravel = (W.Surface.Type == ESurfaceType::Gravel);
			const bool bHeavyBurnout = (W.SkidIntensity > 0.65);
			EmitCloud(
				FVector3d(Wn.X + FMath::FRandRange(-0.12f, 0.12f), GroundY + 0.15, Wn.Z + FMath::FRandRange(-0.12f, 0.12f)),
				FVector3d(Wn.Vx * 0.14 + FMath::FRandRange(-0.75f, 0.75f), 0.62 + FMath::FRandRange(0.f, bHeavyBurnout ? 0.85f : 0.55f), Wn.Vz * 0.14 + FMath::FRandRange(-0.75f, 0.75f)),
				FMath::FRandRange(1.15f, 1.95f),
				0.26, bHeavyBurnout ? 1.75 : 1.40,
				bGravel ? FLinearColor(0.56f, 0.49f, 0.39f, 1.f) : FLinearColor(0.88f, 0.90f, 0.94f, 1.f),
				FMath::Min(0.46, 0.42 * W.SkidIntensity),
				0.52, 1.65, 0.62);
		}
	}
	else
	{
		bHasPrevWheel[WheelIdx] = false;
	}

	// 2. Wet asphalt spray mist & aquaplaning droplet arcs
	if (W.bGrounded && !W.bDetached && W.WaterIntensity > 0.14)
	{
		const bool bAqua = W.bAquaplaning;
		if (FMath::FRand() < W.WaterIntensity * (bAqua ? 0.90 : 0.50))
		{
			EmitCloud(
				FVector3d(Wn.X + FMath::FRandRange(-0.11f, 0.11f), GroundY + 0.16, Wn.Z + FMath::FRandRange(-0.11f, 0.11f)),
				FVector3d(Wn.Vx * 0.22 + FMath::FRandRange(-1.1f, 1.1f), 0.9 + FMath::FRandRange(0.f, bAqua ? 1.8f : 1.0f), Wn.Vz * 0.22 + FMath::FRandRange(-1.1f, 1.1f)),
				FMath::FRandRange(0.65f, 1.1f),
				0.28, bAqua ? 1.55 : 0.95,
				FLinearColor(0.80f, 0.90f, 0.98f, 1.f),
				bAqua ? 0.38 : 0.24, -0.5, 2.2, 0.25);
		}
		if (FMath::FRand() < W.WaterIntensity * (bAqua ? 0.85 : 0.40))
		{
			EmitWaterSplash(FVector3d(Wn.X, GroundY, Wn.Z), Wn.Vx, bAqua ? 2.4 : 1.3, Wn.Vz, bAqua ? 4 : 2);
		}
	}
}

void UKineticVFXComponent::SeedShowcaseCrashFX(const FKineticSoftBodyCar& Car, const FKineticPhysicsWorld& World)
{
	const FCarBasis& B = Car.Basis;
	const double Cx = B.Pos.X + B.Forward.X * 1.48;
	const double Cz = B.Pos.Z + B.Forward.Z * 1.48;

	// 58 settled twisted Fire Orange/ABS/aluminum sheet-metal splinters around crushed nose
	for (int32 K = 0; K < 58; ++K)
	{
		FDebrisShard& D = Debris[DebrisCursor];
		DebrisCursor = (DebrisCursor + 1) % MaxDebris;
		const double Ang = (static_cast<double>(K) / 58.0) * UE_DOUBLE_TWO_PI + FMath::FRandRange(-0.2f, 0.2f);
		const double Rad = FMath::FRandRange(0.68f, 3.25f);
		D.bActive = true;
		D.bSettled = true;
		D.Pos = FVector3d(Cx + FMath::Cos(Ang) * Rad, World.GetGroundHeight(Cx + FMath::Cos(Ang) * Rad, Cz + FMath::Sin(Ang) * Rad) + 0.018, Cz + FMath::Sin(Ang) * Rad);
		D.Vel = FVector3d::ZeroVector;
		D.Rot = FRotator(FMath::FRandRange(-8.f, 8.f), FMath::FRandRange(0.f, 360.f), FMath::FRandRange(-8.f, 8.f));
		D.AngVel = FVector3d::ZeroVector;
		D.BendAmount = FMath::FRandRange(0.45f, 1.15f);
		D.TwistAmount = FMath::FRandRange(-0.90f, 0.90f);
		const float Roll = FMath::FRand();
		if (Roll < 0.42f)      { D.Scale = FVector3d(FMath::FRandRange(0.045f, 0.125f), 0.014, FMath::FRandRange(0.032f, 0.082f)); D.Color = FLinearColor(0.88f, 0.19f, 0.02f, 1.f); }
		else if (Roll < 0.80f) { D.Scale = FVector3d(FMath::FRandRange(0.058f, 0.160f), 0.018, FMath::FRandRange(0.022f, 0.055f)); D.Color = FLinearColor(0.05f, 0.06f, 0.08f, 1.f); }
		else                   { D.Scale = FVector3d(FMath::FRandRange(0.030f, 0.068f), 0.016, FMath::FRandRange(0.022f, 0.048f)); D.Color = FLinearColor(0.72f, 0.76f, 0.82f, 1.f); }
	}

	// 40 glittering tempered glass crystals around front & side windows
	for (int32 K = 0; K < 40; ++K)
	{
		FDebrisShard& G = GlassDebris[GlassDebrisCursor];
		GlassDebrisCursor = (GlassDebrisCursor + 1) % MaxGlassDebris;
		const double Ang = (static_cast<double>(K) / 40.0) * UE_DOUBLE_TWO_PI + FMath::FRandRange(-0.25f, 0.25f);
		const double Rad = FMath::FRandRange(0.60f, 2.65f);
		const double Gx = Cx + FMath::Cos(Ang) * Rad;
		const double Gz = Cz + FMath::Sin(Ang) * Rad;
		G.bActive = true;
		G.bSettled = true;
		G.Pos = FVector3d(Gx, World.GetGroundHeight(Gx, Gz) + 0.014, Gz);
		G.Vel = FVector3d::ZeroVector;
		G.Rot = FRotator(FMath::FRandRange(-15.f, 15.f), FMath::FRandRange(0.f, 360.f), FMath::FRandRange(-15.f, 15.f));
		G.Scale = FVector3d(FMath::FRandRange(0.016f, 0.038f), 0.010, FMath::FRandRange(0.014f, 0.032f));
		G.Color = (K % 3 == 0) ? FLinearColor(0.94f, 0.98f, 1.0f, 0.86f) : FLinearColor(0.78f, 0.93f, 1.0f, 0.80f);
		G.BendAmount = 0.0f;
		G.TwistAmount = 0.0f;
	}

	// Anchor mirror-reflective iridescent glycol coolant / oil puddle right under crushed radiator
	bPuddleAnchored = true;
	const double Px = Cx + B.Left.X * 0.10;
	const double Pz = Cz + B.Left.Z * 0.10;
	PuddlePosSim = FVector3d(Px, World.GetGroundHeight(Px, Pz) + 0.016, Pz);
	PuddleRadius = 0.92;
	if (CoolantPuddleMesh)
	{
		CoolantPuddleMesh->SetVisibility(true);
		CoolantPuddleMesh->SetWorldLocation(SimToUE(PuddlePosSim.X, PuddlePosSim.Y, PuddlePosSim.Z));
		const float S = static_cast<float>(0.28 + PuddleRadius * 0.88);
		CoolantPuddleMesh->SetWorldScale3D(FVector(S * 1.28f, S * 1.16f, 1.f));
	}

	// Locate exact hood/radiator seam (front radiator f0_tm blended with mid-bay f05_tm)
	const FSoftNode* RadFront = Car.FindNode(TEXT("f0_tm"));
	const FSoftNode* RadMid   = Car.FindNode(TEXT("f05_tm"));
	const FSoftNode* Eng      = Car.FindNode(TEXT("engine"));

	FVector3d SeamPos;
	if (RadFront && RadMid)
	{
		SeamPos = FVector3d(
			FMath::Lerp(RadFront->X, RadMid->X, 0.42),
			FMath::Lerp(RadFront->Y, RadMid->Y, 0.42) + 0.03,
			FMath::Lerp(RadFront->Z, RadMid->Z, 0.42));
	}
	else if (RadMid)
	{
		SeamPos = FVector3d(RadMid->X, RadMid->Y + 0.03, RadMid->Z);
	}
	else
	{
		SeamPos = FVector3d(Cx, B.Pos.Y + 0.10, Cz);
	}

	// Subtle ember settle on Showcase wreck without blinding flash light
	EmitSparkBurst(
		FVector3d(SeamPos.X + B.Forward.X * 0.18, FMath::Max(0.28, SeamPos.Y - 0.16), SeamPos.Z + B.Forward.Z * 0.18),
		0.22,
		14,
		-B.Forward.X * 1.4,
		-B.Forward.Z * 1.4,
		false);
	ImpactFlashTimer = 0.0;
	if (ImpactFlashLight) { ImpactFlashLight->SetIntensity(0.f); ImpactFlashLight->SetVisibility(false); }

	// Pre-seed crisp, cohesive rising steam & intertwined V8 charcoal smoke plume anchored right at the hood/radiator seam
	// Spreads gently upward & downwind while keeping the crushed Fire Orange hood clearly visible through translucent steam!
	const FVector3d Downwind = FVector3d(0.76, 0.0, 0.24);
	for (int32 K = 0; K < 24; ++K)
	{
		const double H = static_cast<double>(K) / 23.0;
		const bool bDarkOilSmoke = (K >= 3 && K % 3 == 0);
		const double LateralCurl = FMath::Sin(H * 3.6 + (bDarkOilSmoke ? 1.4 : 0.0)) * (0.06 + H * 0.18);
		const double OriginSpread = 0.06 + H * 0.20;

		FVector3d BaseOrigin = SeamPos;
		if (bDarkOilSmoke && Eng)
		{
			BaseOrigin.X = FMath::Lerp(SeamPos.X, Eng->X, 0.35);
			BaseOrigin.Y = FMath::Max(SeamPos.Y, Eng->Y + 0.14);
			BaseOrigin.Z = FMath::Lerp(SeamPos.Z, Eng->Z, 0.35);
		}

		const FVector3d P(
			BaseOrigin.X + Downwind.X * (H * 0.72) + LateralCurl + FMath::FRandRange(-OriginSpread, OriginSpread) * 0.5,
			BaseOrigin.Y + 0.02 + H * 1.42,
			BaseOrigin.Z + Downwind.Z * (H * 0.72) + FMath::FRandRange(-OriginSpread, OriginSpread) * 0.5);

		const FVector3d V(
			0.42 + FMath::FRandRange(-0.22f, 0.22f),
			1.05 + FMath::FRandRange(0.f, 0.55f),
			0.14 + FMath::FRandRange(-0.22f, 0.22f));

		const double StartSz = 0.17 + H * 0.42;
		const double EndSz   = 1.45 + H * 0.30;
		const double MaxOp   = bDarkOilSmoke ? 0.36 : 0.42; // Translucent so crushed Fire Orange hood stays crisp & readable
		const FLinearColor Col = bDarkOilSmoke
			? FLinearColor(0.14f, 0.16f, 0.20f, 1.f)
			: FLinearColor(0.96f, 0.98f, 1.0f, 1.f);

		EmitCloud(P, V, FMath::FRandRange(1.4f, 2.3f), StartSz, EndSz, Col, MaxOp, bDarkOilSmoke ? 0.80 : 0.95, 1.25, 0.52);
	}
}

void UKineticVFXComponent::UpdateDynamicLights(double Dt, const FKineticSoftBodyCar& Car)
{
	// 1. Impact Spark Flash Light rapid flickering decay (~110 ms)
	if (ImpactFlashLight)
	{
		if (ImpactFlashTimer > 0.0)
		{
			ImpactFlashTimer = FMath::Max(0.0, ImpactFlashTimer - Dt);
			const double Rem = ImpactFlashTimer / FMath::Max(1e-4, ImpactFlashDuration);
			// High-frequency incandescent crackle flicker
			const double Flicker = 0.58 + 0.42 * FMath::Abs(
				FMath::Sin(SimVFXTime * 192.0) * FMath::Cos(SimVFXTime * 117.0 + 0.75));
			const float IntensityCd = static_cast<float>(ImpactFlashPeakIntensity * FMath::Pow(Rem, 1.6) * Flicker);
			ImpactFlashLight->SetIntensity(IntensityCd);
			ImpactFlashLight->SetAttenuationRadius(static_cast<float>(360.0 + 290.0 * Rem));
			if (ImpactFlashTimer <= 0.0 || IntensityCd < 15.f)
			{
				ImpactFlashTimer = 0.0;
				ImpactFlashPeakIntensity = 0.0;
				ImpactFlashLight->SetIntensity(0.f);
				ImpactFlashLight->SetVisibility(false);
			}
		}
	}

	// 2. Dynamic Red Brake-Light Glow Light behind BMW M3 taillights
	if (BrakeGlowLight)
	{
		const double RearIntegrity = Car.GetZoneIntegrity(EZoneType::Rear);
		if (Car.Brake > 0.15 && RearIntegrity > 0.35)
		{
			FVector3d TailGlowSim;
			if (const FSoftNode* RearMid = Car.FindNode(TEXT("r1_tm")))
			{
				TailGlowSim = FVector3d(
					RearMid->X - Car.Basis.Forward.X * 0.42,
					FMath::Max(0.42, RearMid->Y - 0.18),
					RearMid->Z - Car.Basis.Forward.Z * 0.42);
			}
			else
			{
				TailGlowSim = FVector3d(
					Car.Basis.Pos.X - Car.Basis.Forward.X * 2.58,
					FMath::Max(0.42, Car.Basis.Pos.Y + 0.10),
					Car.Basis.Pos.Z - Car.Basis.Forward.Z * 2.58);
			}
			BrakeGlowLight->SetWorldLocation(SimToUE(TailGlowSim.X, TailGlowSim.Y, TailGlowSim.Z));
			BrakeGlowLight->SetLightColor(FLinearColor(1.0f, 0.04f, 0.02f), true);
			BrakeGlowLight->SetIntensity(static_cast<float>(14000.0 * FMath::Clamp(Car.Brake, 0.0, 1.0)));
			BrakeGlowLight->SetAttenuationRadius(420.f);
			BrakeGlowLight->SetVisibility(true);
		}
		else
		{
			BrakeGlowLight->SetIntensity(0.f);
			BrakeGlowLight->SetVisibility(false);
		}
	}
}

void UKineticVFXComponent::UpdateVFX(
	float DeltaSeconds,
	const FKineticSoftBodyCar& Car,
	const FKineticPhysicsWorld& World,
	const FVector& CameraPosUE,
	const FVector& CameraRightUE,
	const FVector& CameraUpUE)
{
	const double Dt = FMath::Clamp(static_cast<double>(DeltaSeconds), 0.001, 0.05);
	SimVFXTime += Dt;

	// 0. Update dynamic Lumen lights (spark flash pulse & red brake glow)
	UpdateDynamicLights(Dt, Car);

	// 1. Continuous ruptured radiator high-pressure steam + dark charcoal V8 oil smoke + spreading coolant puddle
	if (Car.bRadiatorDamaged)
	{
		const FSoftNode* RadFront = Car.FindNode(TEXT("f0_tm"));
		const FSoftNode* RadMid   = Car.FindNode(TEXT("f05_tm"));
		const FSoftNode* Eng      = Car.FindNode(TEXT("engine"));
		if (RadMid && Eng)
		{
			const double Rx = RadFront ? FMath::Lerp(RadFront->X, RadMid->X, 0.42) : (RadMid->X + Eng->X) * 0.5;
			const double Ry = RadFront ? (FMath::Lerp(RadFront->Y, RadMid->Y, 0.42) + 0.03) : (FMath::Max(RadMid->Y, Eng->Y) + 0.06);
			const double Rz = RadFront ? FMath::Lerp(RadFront->Z, RadMid->Z, 0.42) : (RadMid->Z + Eng->Z) * 0.5;

			// Bright white high-pressure radiator steam jetting out of the crushed hood seam
			if (FMath::FRand() < FMath::Min(0.95, Dt * 38.0))
			{
				EmitCloud(
					FVector3d(Rx + FMath::FRandRange(-0.18f, 0.18f), Ry + 0.02, Rz + FMath::FRandRange(-0.14f, 0.14f)),
					FVector3d(0.42 + FMath::FRandRange(-0.32f, 0.32f), 1.35 + FMath::FRandRange(0.f, 0.85f), 0.12 + FMath::FRandRange(-0.28f, 0.28f)),
					FMath::FRandRange(1.55f, 2.45f),
					0.18, 1.72,
					FLinearColor(0.96f, 0.98f, 1.0f, 1.f),
					0.44, 0.98, 1.24, 0.58);
			}

			// Intertwined darker buoyant charcoal V8 oil smoke from damaged engine bay
			if (!Car.bEngineAlive && FMath::FRand() < FMath::Min(0.68, Dt * 20.0))
			{
				const double Ex = FMath::Lerp(Rx, Eng->X, 0.45);
				const double Ey = FMath::Max(Ry, Eng->Y + 0.14);
				const double Ez = FMath::Lerp(Rz, Eng->Z, 0.45);
				EmitCloud(
					FVector3d(Ex + FMath::FRandRange(-0.16f, 0.16f), Ey, Ez + FMath::FRandRange(-0.16f, 0.16f)),
					FVector3d(0.48 + FMath::FRandRange(-0.28f, 0.28f), 1.12 + FMath::FRandRange(0.f, 0.72f), 0.14 + FMath::FRandRange(-0.26f, 0.26f)),
					FMath::FRandRange(1.85f, 2.75f),
					0.22, 1.88,
					FLinearColor(0.14f, 0.16f, 0.20f, 1.f),
					0.40, 0.82, 1.18, 0.64);
			}

			// Spreading glossy glycol/oil puddle beneath wrecked nose
			if (Car.SpeedKmh < 12.0 && CoolantPuddleMesh)
			{
				if (!bPuddleAnchored)
				{
					bPuddleAnchored = true;
					CoolantPuddleMesh->SetVisibility(true);
					const double Px = Rx + Car.Basis.Forward.X * 0.24;
					const double Pz = Rz + Car.Basis.Forward.Z * 0.24;
					PuddlePosSim = FVector3d(Px, World.GetGroundHeight(Px, Pz) + 0.016, Pz);
					CoolantPuddleMesh->SetWorldLocation(SimToUE(PuddlePosSim.X, PuddlePosSim.Y, PuddlePosSim.Z));
				}
				PuddleRadius = FMath::Min(1.0, PuddleRadius + Dt * 0.28);
				const float S = static_cast<float>(0.26 + PuddleRadius * 0.88);
				CoolantPuddleMesh->SetWorldScale3D(FVector(S * 1.24f, S * 1.14f, 1.f));
			}
		}
	}

	// 2. Step and upload all dynamic VFX meshes
	StepAndUploadSparks(Dt, World, CameraPosUE);
	StepAndUploadClouds(Dt, CameraPosUE, CameraRightUE, CameraUpUE);
	StepAndUploadWaterDrops(Dt);
	StepAndUploadDebrisPool(Debris, DebrisMesh, DebrisMat, bDebrisMeshCreated, Dt, 0.018, false);
	StepAndUploadDebrisPool(GlassDebris, GlassDebrisMesh, GlassShardMat, bGlassMeshCreated, Dt, 0.014, true);

	// 3. Upload tire skidmarks if changed
	if (bSkidDirty && SkidmarkMesh)
	{
		bSkidDirty = false;
		TArray<FProcMeshTangent> EmptyTan;
		if (!bSkidMeshCreated)
		{
			bSkidMeshCreated = true;
			SkidmarkMesh->CreateMeshSection_LinearColor(0, SkidVerts, SkidTris, SkidNorms, SkidUVs, SkidColors, EmptyTan, false);
			if (SkidMat) SkidmarkMesh->SetMaterial(0, SkidMat);
		}
		else
		{
			SkidmarkMesh->UpdateMeshSection_LinearColor(0, SkidVerts, SkidNorms, SkidUVs, SkidColors, EmptyTan);
		}
	}
}

void UKineticVFXComponent::StepAndUploadSparks(double Dt, const FKineticPhysicsWorld& World, const FVector& CameraPosUE)
{
	if (!SparkMesh) return;

	TArray<FVector> Verts, Norms;
	TArray<int32> Tris;
	TArray<FVector2D> UVs;
	TArray<FLinearColor> Colors;
	Verts.Reserve(MaxSparks * 4);

	for (int32 I = 0; I < MaxSparks; ++I)
	{
		FSparkParticle& S = Sparks[I];
		if (!S.bActive) continue;

		S.Life -= Dt;
		if (S.Life <= 0.0) { S.bActive = false; continue; }

		const double Grav = S.bIsEmber ? 7.8 : 13.8;
		const double DragRate = S.bIsEmber ? 2.6 : 1.95;
		S.Vel.Y -= Grav * Dt;
		const double Drag = FMath::Exp(-DragRate * Dt);
		S.Vel.X *= Drag;
		S.Vel.Z *= Drag;
		if (S.bIsEmber)
		{
			// Subtle thermal updraft flutter for floating embers
			S.Vel.X += FMath::Sin(SimVFXTime * 5.2 + I * 1.7) * 0.65 * Dt;
		}
		S.Pos += S.Vel * Dt;

		const double Gh = World.GetGroundHeight(S.Pos.X, S.Pos.Z);
		if (S.Pos.Y < Gh + 0.022)
		{
			const double PreVy = S.Vel.Y;
			S.Pos.Y = Gh + 0.022;
			S.Vel.Y = FMath::Abs(PreVy) * (S.bIsEmber ? 0.28 : 0.44);
			S.Vel.X *= 0.78;
			S.Vel.Z *= 0.78;
			if (!S.bHasSplit && FMath::Sqrt(S.Vel.X * S.Vel.X + PreVy * PreVy + S.Vel.Z * S.Vel.Z) > 4.2)
			{
				S.bHasSplit = true;
				SpawnSecondaryBounceSpark(S.Pos, FVector3d(S.Vel.X, PreVy, S.Vel.Z));
			}
		}

		// Velocity-stretched camera-facing HDR plasma ribbon in UE cm
		const FVector HeadUE = SimToUE(S.Pos.X, S.Pos.Y, S.Pos.Z);
		const FVector VelUE = SimDirToUE(S.Vel.X, S.Vel.Y, S.Vel.Z);
		const double Spd = S.Vel.Size();
		const FVector VelDir = Spd > 0.08 ? VelUE.GetSafeNormal() : FVector::UpVector;
		const FVector ToCam = (CameraPosUE - HeadUE).GetSafeNormal();
		FVector Side = FVector::CrossProduct(ToCam, VelDir);
		if (Side.SizeSquared() < 1e-5f) Side = FVector::RightVector;
		Side.Normalize();
		const FVector QuadN = FVector::CrossProduct(VelDir, Side).GetSafeNormal();

		const double T = FMath::Clamp(S.Life / FMath::Max(1e-4, S.MaxLife), 0.0, 1.0);
		// Longer dramatic motion-stretched ribbons for main sparks, compact glowing teardrops for embers
		const float StreakCm = S.bIsEmber
			? static_cast<float>(FMath::Clamp(Spd * 0.028, 0.045, 0.36) * (0.55 + 0.45 * T) * 100.0)
			: static_cast<float>(FMath::Clamp(Spd * 0.058, 0.10, 1.32) * (0.48 + 0.52 * T) * 100.0);
		const float HalfW = static_cast<float>(S.Thickness * (0.78 + 0.38 * T) * 68.0);

		const FVector TailUE = HeadUE - VelDir * StreakCm;
		const int32 Base = Verts.Num();
		Verts.Add(TailUE - Side * HalfW);
		Verts.Add(HeadUE - Side * HalfW);
		Verts.Add(HeadUE + Side * HalfW);
		Verts.Add(TailUE + Side * HalfW);
		Norms.Add(QuadN); Norms.Add(QuadN); Norms.Add(QuadN); Norms.Add(QuadN);
		UVs.Add(FVector2D(0.f, 0.f)); UVs.Add(FVector2D(1.f, 0.f)); UVs.Add(FVector2D(1.f, 1.f)); UVs.Add(FVector2D(0.f, 1.f));

		// High-contrast incandescent white-gold head fading into blazing amber & deep crimson embers
		const double HeadT = S.bIsEmber ? T * 0.72 : T;
		const double TailT = HeadT * 0.58;
		const float HeadA = static_cast<float>(FMath::Pow(T, 0.52));
		const float TailA = HeadA * 0.72f;

		const FLinearColor HeadCol(
			1.0f,
			static_cast<float>(0.18 + 0.80 * FMath::Pow(HeadT, 1.05)),
			static_cast<float>(0.02 + 0.76 * FMath::Pow(HeadT, 2.10)),
			HeadA);
		const FLinearColor TailCol(
			0.96f,
			static_cast<float>(0.10 + 0.52 * FMath::Pow(TailT, 1.25)),
			static_cast<float>(0.01 + 0.22 * FMath::Pow(TailT, 2.40)),
			TailA);

		Colors.Add(TailCol);
		Colors.Add(HeadCol);
		Colors.Add(HeadCol);
		Colors.Add(TailCol);

		Tris.Add(Base + 0); Tris.Add(Base + 2); Tris.Add(Base + 1);
		Tris.Add(Base + 0); Tris.Add(Base + 3); Tris.Add(Base + 2);
	}

	if (Verts.Num() == 0)
	{
		if (bSparkMeshCreated) { SparkMesh->ClearAllMeshSections(); bSparkMeshCreated = false; }
		return;
	}
	TArray<FProcMeshTangent> EmptyTan;
	SparkMesh->CreateMeshSection_LinearColor(0, Verts, Tris, Norms, UVs, Colors, EmptyTan, false);
	if (SparkMat) SparkMesh->SetMaterial(0, SparkMat);
	bSparkMeshCreated = true;
}

void UKineticVFXComponent::StepAndUploadClouds(double Dt, const FVector& CameraPosUE, const FVector& CameraRightUE, const FVector& CameraUpUE)
{
	if (!CloudMesh) return;

	struct FCloudSortItem
	{
		int32 Index;
		float DistSq;
	};
	TArray<FCloudSortItem> ActiveSorted;
	ActiveSorted.Reserve(MaxClouds);

	for (int32 I = 0; I < MaxClouds; ++I)
	{
		FCloudParticle& C = Clouds[I];
		if (!C.bActive) continue;
		C.Life -= Dt;
		if (C.Life <= 0.0) { C.bActive = false; continue; }

		// Buoyancy + subtle lateral turbulent wind curl (sin(Time * 2.1 + Pos.Y * 1.4))
		C.Vel.Y += C.Buoyancy * Dt;
		const double WindCurl = FMath::Sin(SimVFXTime * 2.1 + C.Pos.Y * 1.4 + C.CurlPhase);
		const double CrossCurl = FMath::Cos(SimVFXTime * 1.65 + C.Pos.Y * 1.15 + C.CurlPhase * 0.7);
		C.Vel.X += (0.24 + WindCurl * C.CurlAmp) * Dt;
		C.Vel.Z += (CrossCurl * C.CurlAmp * 0.62) * Dt;

		const double D = FMath::Exp(-C.Drag * Dt);
		C.Vel.X *= D;
		C.Vel.Z *= D;
		C.Pos += C.Vel * Dt;
		C.Rot += C.VRot * Dt;

		const FVector PosUE = SimToUE(C.Pos.X, C.Pos.Y, C.Pos.Z);
		ActiveSorted.Add({ I, static_cast<float>(FVector::DistSquared(CameraPosUE, PosUE)) });
	}

	if (ActiveSorted.Num() == 0)
	{
		if (bCloudMeshCreated) { CloudMesh->ClearAllMeshSections(); bCloudMeshCreated = false; }
		return;
	}

	// Back-to-front painter sort for crisp volumetric smoke layering
	ActiveSorted.Sort([](const FCloudSortItem& A, const FCloudSortItem& B) { return A.DistSq > B.DistSq; });

	TArray<FVector> Verts, Norms;
	TArray<int32> Tris;
	TArray<FVector2D> UVs;
	TArray<FLinearColor> Colors;
	Verts.Reserve(ActiveSorted.Num() * 4);
	const FVector QuadN = FVector::CrossProduct(CameraUpUE, CameraRightUE).GetSafeNormal();

	for (const FCloudSortItem& Item : ActiveSorted)
	{
		const FCloudParticle& C = Clouds[Item.Index];
		const double Age = 1.0 - C.Life / FMath::Max(1e-4, C.MaxLife);
		const float HalfSizeCm = static_cast<float>((C.SizeStart + (C.SizeEnd - C.SizeStart) * FMath::Pow(Age, 0.72)) * 50.0);
		const float FadeIn = static_cast<float>(FMath::Min(1.0, Age * 5.8));
		const float FadeOut = static_cast<float>(FMath::Pow(1.0 - Age, 1.48));
		const float Opacity = FMath::Clamp(static_cast<float>(C.MaxOpacity) * FadeIn * FadeOut, 0.f, 0.90f);

		const float Cr = FMath::Cos(static_cast<float>(C.Rot));
		const float Sr = FMath::Sin(static_cast<float>(C.Rot));
		const FVector RVec = (CameraRightUE * Cr + CameraUpUE * Sr) * HalfSizeCm;
		const FVector UVec = (-CameraRightUE * Sr + CameraUpUE * Cr) * HalfSizeCm;
		const FVector CenterUE = SimToUE(C.Pos.X, C.Pos.Y, C.Pos.Z);

		const int32 Base = Verts.Num();
		Verts.Add(CenterUE - RVec - UVec);
		Verts.Add(CenterUE + RVec - UVec);
		Verts.Add(CenterUE + RVec + UVec);
		Verts.Add(CenterUE - RVec + UVec);
		Norms.Add(QuadN); Norms.Add(QuadN); Norms.Add(QuadN); Norms.Add(QuadN);
		UVs.Add(FVector2D(0.f, 0.f)); UVs.Add(FVector2D(1.f, 0.f)); UVs.Add(FVector2D(1.f, 1.f)); UVs.Add(FVector2D(0.f, 1.f));

		const FLinearColor Col(C.Color.R, C.Color.G, C.Color.B, Opacity);
		Colors.Add(Col); Colors.Add(Col); Colors.Add(Col); Colors.Add(Col);

		Tris.Add(Base + 0); Tris.Add(Base + 2); Tris.Add(Base + 1);
		Tris.Add(Base + 0); Tris.Add(Base + 3); Tris.Add(Base + 2);
	}

	TArray<FProcMeshTangent> EmptyTan;
	CloudMesh->CreateMeshSection_LinearColor(0, Verts, Tris, Norms, UVs, Colors, EmptyTan, false);
	if (SmokeMat) CloudMesh->SetMaterial(0, SmokeMat);
	bCloudMeshCreated = true;
}

void UKineticVFXComponent::StepAndUploadWaterDrops(double Dt)
{
	if (!WaterDropMesh) return;

	TArray<FVector> Verts, Norms;
	TArray<int32> Tris;
	TArray<FVector2D> UVs;
	TArray<FLinearColor> Colors;

	for (int32 I = 0; I < MaxDrops; ++I)
	{
		FWaterDrop& D = Drops[I];
		if (!D.bActive) continue;
		D.Life -= Dt;
		D.Vel.Y -= 11.5 * Dt;
		D.Pos += D.Vel * Dt;
		if (D.Life <= 0.0 || D.Pos.Y < 0.02) { D.bActive = false; continue; }

		const FVector P = SimToUE(D.Pos.X, D.Pos.Y, D.Pos.Z);
		const FVector VDir = SimDirToUE(D.Vel.X, D.Vel.Y, D.Vel.Z).GetSafeNormal();
		FVector Side = FVector::CrossProduct(VDir, FVector::UpVector);
		if (Side.SizeSquared() < 1e-4f) Side = FVector::RightVector;
		Side.Normalize();
		const FVector Up = FVector::CrossProduct(Side, VDir).GetSafeNormal();

		const float S = static_cast<float>(D.Scale * (0.45 + 0.55 * (D.Life / D.MaxLife)));
		const float Len = S * 4.5f;
		const float W = S * 1.4f;
		const int32 Base = Verts.Num();
		Verts.Add(P - VDir * Len);
		Verts.Add(P + Side * W);
		Verts.Add(P + VDir * Len);
		Verts.Add(P - Side * W);
		Norms.Add(Up); Norms.Add(Up); Norms.Add(Up); Norms.Add(Up);
		UVs.Add(FVector2D(0, 0)); UVs.Add(FVector2D(1, 0)); UVs.Add(FVector2D(1, 1)); UVs.Add(FVector2D(0, 1));
		const FLinearColor Col(0.84f, 0.94f, 1.0f, 0.62f);
		Colors.Add(Col); Colors.Add(Col); Colors.Add(Col); Colors.Add(Col);
		Tris.Add(Base + 0); Tris.Add(Base + 2); Tris.Add(Base + 1);
		Tris.Add(Base + 0); Tris.Add(Base + 3); Tris.Add(Base + 2);
	}

	if (Verts.Num() == 0)
	{
		if (bDropMeshCreated) { WaterDropMesh->ClearAllMeshSections(); bDropMeshCreated = false; }
		return;
	}
	TArray<FProcMeshTangent> EmptyTan;
	WaterDropMesh->CreateMeshSection_LinearColor(0, Verts, Tris, Norms, UVs, Colors, EmptyTan, false);
	if (WaterDropMat) WaterDropMesh->SetMaterial(0, WaterDropMat);
	bDropMeshCreated = true;
}

void UKineticVFXComponent::StepAndUploadDebrisPool(
	TArray<FDebrisShard>& Pool,
	UProceduralMeshComponent* Comp,
	UMaterialInterface* Mat,
	bool& bCreated,
	double Dt,
	double RestY,
	bool bIsCrystal)
{
	if (!Comp) return;

	bool bAnyActive = false;
	bool bAnyMoving = false;
	for (FDebrisShard& D : Pool)
	{
		if (!D.bActive) continue;
		bAnyActive = true;
		if (D.bSettled) continue;
		bAnyMoving = true;

		D.Vel.Y -= 11.8 * Dt;
		D.Pos += D.Vel * Dt;
		D.Rot.Pitch += static_cast<float>(D.AngVel.X * Dt);
		D.Rot.Yaw   += static_cast<float>(D.AngVel.Y * Dt);
		D.Rot.Roll  += static_cast<float>(D.AngVel.Z * Dt);

		if (D.Pos.Y < RestY)
		{
			D.Pos.Y = RestY;
			D.Vel.Y = FMath::Abs(D.Vel.Y) * 0.34;
			D.Vel.X *= 0.70; D.Vel.Z *= 0.70;
			D.AngVel *= 0.65;
			if (FMath::Abs(D.Vel.Y) < 0.18 && FMath::Sqrt(D.Vel.X * D.Vel.X + D.Vel.Z * D.Vel.Z) < 0.25)
			{
				D.bSettled = true;
				D.Rot.Pitch = 0.f; D.Rot.Roll = 0.f;
			}
		}
	}

	if (!bAnyActive)
	{
		if (bCreated) { Comp->ClearAllMeshSections(); bCreated = false; }
		return;
	}
	if (!bAnyMoving && bCreated) return;

	TArray<FVector> Verts, Norms;
	TArray<int32> Tris;
	TArray<FVector2D> UVs;
	TArray<FLinearColor> Colors;
	Verts.Reserve(Pool.Num() * (bIsCrystal ? 18 : 16));

	for (const FDebrisShard& D : Pool)
	{
		if (!D.bActive) continue;
		const FVector CenterUE = SimToUE(D.Pos.X, D.Pos.Y, D.Pos.Z);
		const FQuat Q = D.Rot.Quaternion();
		const float Hx = static_cast<float>(D.Scale.X * 100.0);
		const float Hy = static_cast<float>(D.Scale.Z * 100.0);
		const float Hz = static_cast<float>(D.Scale.Y * 100.0);

		if (bIsCrystal)
		{
			// Glittering faceted tempered glass shard (sharp flat-shaded crystalline faces)
			const FVector LocalPts[6] = {
				FVector( Hx * 1.15f,  0.f,         Hz * 0.25f),
				FVector(-Hx * 0.85f,  Hy * 0.92f,  0.f),
				FVector(-Hx * 0.75f, -Hy * 0.96f,  Hz * 0.15f),
				FVector( Hx * 0.10f,  0.f,         Hz * 1.45f),
				FVector(-Hx * 0.05f,  0.f,        -Hz * 1.05f),
				FVector( Hx * 0.45f,  Hy * 0.62f, -Hz * 0.20f)
			};
			FVector WorldPts[6];
			for (int32 K = 0; K < 6; ++K)
			{
				WorldPts[K] = CenterUE + Q.RotateVector(LocalPts[K]);
			}
			const int32 CrystalFaces[24] = {
				0, 3, 5,  5, 3, 1,  1, 3, 2,  2, 3, 0,
				0, 5, 4,  5, 1, 4,  1, 2, 4,  2, 0, 4
			};
			for (int32 F = 0; F < 24; F += 3)
			{
				const FVector& P0 = WorldPts[CrystalFaces[F + 0]];
				const FVector& P1 = WorldPts[CrystalFaces[F + 1]];
				const FVector& P2 = WorldPts[CrystalFaces[F + 2]];
				FVector FaceN = FVector::CrossProduct(P2 - P0, P1 - P0).GetSafeNormal();
				if (FaceN.IsNearlyZero()) FaceN = FVector::UpVector;
				const int32 Base = Verts.Num();
				Verts.Add(P0); Verts.Add(P1); Verts.Add(P2);
				Norms.Add(FaceN); Norms.Add(FaceN); Norms.Add(FaceN);
				UVs.Add(FVector2D(0.f, 0.f)); UVs.Add(FVector2D(1.f, 0.f)); UVs.Add(FVector2D(0.5f, 1.f));
				Colors.Add(D.Color); Colors.Add(D.Color); Colors.Add(D.Color);
				Tris.Add(Base + 0); Tris.Add(Base + 1); Tris.Add(Base + 2);
			}
		}
		else
		{
			// Richer irregular jagged twisted sheet-metal splinter (curved 8-vertex bent strip, double-sided with crisp surface normals)
			const float Bend = FMath::Max(0.25f, D.BendAmount);
			const float Tw   = D.TwistAmount;
			const float Thick = FMath::Max(0.45f, Hz * 0.35f);

			// 4 longitudinal stations x 2 jagged edges = 8 curved strip control vertices
			const FVector StripPts[8] = {
				// Station 0 (sheared root)
				FVector(-Hx * 1.05f, -Hy * 0.78f,  Hz * (0.15f - 0.35f * Tw)),
				FVector(-Hx * 0.86f,  Hy * 0.96f,  Hz * (-0.18f + 0.35f * Tw)),
				// Station 1 (buckled crest)
				FVector(-Hx * 0.30f, -Hy * 0.98f,  Hz * (1.25f * Bend + 0.25f * Tw)),
				FVector(-Hx * 0.22f,  Hy * 0.84f,  Hz * (0.85f * Bend - 0.25f * Tw)),
				// Station 2 (twisted inflection fold)
				FVector( Hx * 0.38f, -Hy * 0.68f,  Hz * (0.52f * Bend - 0.55f * Tw)),
				FVector( Hx * 0.32f,  Hy * 0.92f,  Hz * (-0.42f * Bend + 0.65f * Tw)),
				// Station 3 (jagged curled tip)
				FVector( Hx * 1.16f, -Hy * 0.22f,  Hz * (0.95f * Bend - 0.35f * Tw)),
				FVector( Hx * 0.88f,  Hy * 0.46f,  Hz * (0.18f * Bend + 0.55f * Tw))
			};

			FVector WorldTop[8];
			FVector WorldNorm[8];
			for (int32 K = 0; K < 8; ++K)
			{
				WorldTop[K] = CenterUE + Q.RotateVector(StripPts[K]);
				WorldNorm[K] = FVector::ZeroVector;
			}

			// 3 curved segments = 6 front triangles (UE CW outward winding)
			static constexpr int32 StripTris[18] = {
				0, 1, 3,  0, 3, 2,
				2, 3, 5,  2, 5, 4,
				4, 5, 7,  4, 7, 6
			};

			// Accumulate curved smooth normals across the 8 bent-strip vertices
			for (int32 F = 0; F < 18; F += 3)
			{
				const int32 I0 = StripTris[F + 0];
				const int32 I1 = StripTris[F + 1];
				const int32 I2 = StripTris[F + 2];
				const FVector FN = FVector::CrossProduct(WorldTop[I2] - WorldTop[I0], WorldTop[I1] - WorldTop[I0]);
				WorldNorm[I0] += FN;
				WorldNorm[I1] += FN;
				WorldNorm[I2] += FN;
			}
			for (int32 K = 0; K < 8; ++K)
			{
				if (!WorldNorm[K].Normalize()) WorldNorm[K] = FVector::UpVector;
			}

			// Top surface (8 verts)
			const int32 TopBase = Verts.Num();
			for (int32 K = 0; K < 8; ++K)
			{
				Verts.Add(WorldTop[K]);
				Norms.Add(WorldNorm[K]);
				UVs.Add(FVector2D(static_cast<float>(K / 2) / 3.f, (K & 1) ? 1.f : 0.f));
				Colors.Add(D.Color);
			}
			for (int32 F = 0; F < 18; ++F)
			{
				Tris.Add(TopBase + StripTris[F]);
			}

			// Underside surface (slightly darkened primer/sheet-metal backing so bent strips read from every camera angle)
			const FLinearColor BackCol(D.Color.R * 0.55f, D.Color.G * 0.55f, D.Color.B * 0.58f, D.Color.A);
			const int32 BotBase = Verts.Num();
			for (int32 K = 0; K < 8; ++K)
			{
				Verts.Add(WorldTop[K] - WorldNorm[K] * Thick);
				Norms.Add(-WorldNorm[K]);
				UVs.Add(FVector2D(static_cast<float>(K / 2) / 3.f, (K & 1) ? 1.f : 0.f));
				Colors.Add(BackCol);
			}
			for (int32 F = 0; F < 18; F += 3)
			{
				Tris.Add(BotBase + StripTris[F + 0]);
				Tris.Add(BotBase + StripTris[F + 2]);
				Tris.Add(BotBase + StripTris[F + 1]);
			}
		}
	}

	TArray<FProcMeshTangent> EmptyTan;
	Comp->CreateMeshSection_LinearColor(0, Verts, Tris, Norms, UVs, Colors, EmptyTan, false);
	if (Mat) Comp->SetMaterial(0, Mat);
	bCreated = true;
}
