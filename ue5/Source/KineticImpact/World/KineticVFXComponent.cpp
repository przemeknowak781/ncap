#include "KineticVFXComponent.h"
#include "Physics/KineticSoftBodyCar.h"
#include "Physics/KineticPhysicsWorld.h"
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
		FVector(-112.f, -112.f, 0.f),
		FVector( 112.f, -112.f, 0.f),
		FVector( 112.f,  112.f, 0.f),
		FVector(-112.f,  112.f, 0.f)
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
	int32 Spawned = 0;
	const double BaseSpd = FMath::Sqrt(BaseVx * BaseVx + BaseVz * BaseVz);

	for (int32 I = 0; I < MaxSparks && Spawned < Count; ++I)
	{
		FSparkParticle& S = Sparks[I];
		if (S.bActive) continue;

		S.bActive = true;
		S.bHasSplit = false;
		S.Pos.X = SimPos.X + FMath::FRandRange(-0.11f, 0.11f);
		S.Pos.Y = FMath::Max(0.035, SimPos.Y + FMath::FRandRange(0.f, bIsScrape ? 0.06f : 0.14f));
		S.Pos.Z = SimPos.Z + FMath::FRandRange(-0.11f, 0.11f);

		if (bIsScrape)
		{
			const double BackX = BaseSpd > 0.8 ? -BaseVx / BaseSpd : FMath::FRandRange(-0.5f, 0.5f);
			const double BackZ = BaseSpd > 0.8 ? -BaseVz / BaseSpd : FMath::FRandRange(-0.5f, 0.5f);
			const double EjectSpd = FMath::FRandRange(5.5f, 16.5f) * (0.55 + Intensity * 0.6);
			const double Spread = FMath::FRandRange(-0.36f, 0.36f);
			const double DirX = BackX * FMath::Cos(Spread) - BackZ * FMath::Sin(Spread);
			const double DirZ = BackX * FMath::Sin(Spread) + BackZ * FMath::Cos(Spread);
			S.Vel.X = BaseVx * 0.22 + DirX * EjectSpd;
			S.Vel.Y = 0.22 + FMath::FRandRange(0.f, 1.35f) * FMath::Min(1.1, Intensity);
			S.Vel.Z = BaseVz * 0.22 + DirZ * EjectSpd;
			S.MaxLife = FMath::FRandRange(0.22f, 0.52f);
			S.Thickness = FMath::FRandRange(0.015f, 0.027f);
		}
		else
		{
			const double Spd = FMath::FRandRange(4.8f, 18.0f) * (0.5 + Intensity * 0.65);
			const double Ang = FMath::FRandRange(0.f, UE_TWO_PI);
			S.Vel.X = BaseVx * 0.25 + FMath::Cos(Ang) * Spd;
			S.Vel.Y = 1.1 + FMath::FRandRange(0.f, 4.8f) * Intensity;
			S.Vel.Z = BaseVz * 0.25 + FMath::Sin(Ang) * Spd;
			S.MaxLife = FMath::FRandRange(0.26f, 0.64f);
			S.Thickness = FMath::FRandRange(0.018f, 0.034f);
		}
		S.Life = S.MaxLife;
		++Spawned;
	}
}

void UKineticVFXComponent::SpawnSecondaryBounceSpark(const FVector3d& Pos, const FVector3d& Vel)
{
	for (int32 I = 0; I < MaxSparks; ++I)
	{
		FSparkParticle& S = Sparks[I];
		if (S.bActive) continue;
		S.bActive = true;
		S.bHasSplit = true;
		S.Pos = Pos;
		S.Vel.X = Vel.X * FMath::FRandRange(0.55f, 0.90f) + FMath::FRandRange(-1.6f, 1.6f);
		S.Vel.Y = FMath::Abs(Vel.Y) * FMath::FRandRange(0.35f, 0.80f) + 0.35;
		S.Vel.Z = Vel.Z * FMath::FRandRange(0.55f, 0.90f) + FMath::FRandRange(-1.6f, 1.6f);
		S.MaxLife = FMath::FRandRange(0.12f, 0.26f);
		S.Life = S.MaxLife;
		S.Thickness = 0.012;
		return;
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
	double Drag)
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
		C.VRot = FMath::FRandRange(-0.85f, 0.85f);
		C.Color = Color;
		C.MaxOpacity = MaxOpacity;
		C.Buoyancy = Buoyancy;
		C.Drag = Drag;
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
		const int32 Count = bIsTempered ? 48 : 22;
		for (int32 K = 0; K < Count; ++K)
		{
			FDebrisShard& D = GlassDebris[GlassDebrisCursor];
			GlassDebrisCursor = (GlassDebrisCursor + 1) % MaxGlassDebris;
			D.bActive = true;
			D.bSettled = false;
			D.Pos = FVector3d(
				SimPos.X + FMath::FRandRange(-0.25f, 0.25f),
				SimPos.Y + FMath::FRandRange(-0.14f, 0.18f),
				SimPos.Z + FMath::FRandRange(-0.32f, 0.32f));
			const double Spd = bIsTempered ? FMath::FRandRange(2.2f, 8.0f) : FMath::FRandRange(3.2f, 11.4f);
			const double Ang = FMath::FRandRange(0.f, UE_TWO_PI);
			D.Vel = FVector3d(BaseVx * 0.42 + FMath::Cos(Ang) * Spd, 0.8 + FMath::FRandRange(0.f, 4.2f), BaseVz * 0.42 + FMath::Sin(Ang) * Spd);
			D.Rot = FRotator(FMath::FRandRange(0.f, 360.f), FMath::FRandRange(0.f, 360.f), FMath::FRandRange(0.f, 360.f));
			D.AngVel = FVector3d(FMath::FRandRange(-600.f, 600.f), FMath::FRandRange(-600.f, 600.f), FMath::FRandRange(-600.f, 600.f));
			const double S = bIsTempered ? FMath::FRandRange(0.015f, 0.028f) : FMath::FRandRange(0.024f, 0.062f);
			D.Scale = FVector3d(S, S * 0.45, S * FMath::FRandRange(0.7f, 1.2f));
			D.Color = FMath::FRand() < 0.6f ? FLinearColor(0.84f, 0.94f, 1.0f, 0.78f) : FLinearColor(0.68f, 0.86f, 0.98f, 0.74f);
		}
		return;
	}

	const int32 Count = FMath::Clamp(FMath::CeilToInt(12.0 * Intensity), 4, 24);
	for (int32 K = 0; K < Count; ++K)
	{
		FDebrisShard& D = Debris[DebrisCursor];
		DebrisCursor = (DebrisCursor + 1) % MaxDebris;
		D.bActive = true;
		D.bSettled = false;
		D.Pos = FVector3d(
			SimPos.X + FMath::FRandRange(-0.35f, 0.35f),
			SimPos.Y + FMath::FRandRange(0.02f, 0.45f),
			SimPos.Z + FMath::FRandRange(-0.30f, 0.30f));
		const double Spd = FMath::FRandRange(3.5f, 12.5f) * FMath::Max(0.4, Intensity);
		const double Ang = FMath::FRandRange(0.f, UE_TWO_PI);
		D.Vel = FVector3d(BaseVx * 0.32 + FMath::Cos(Ang) * Spd, 1.8 + FMath::FRandRange(0.f, 5.2f) * Intensity, BaseVz * 0.32 + FMath::Sin(Ang) * Spd);
		D.Rot = FRotator(FMath::FRandRange(0.f, 360.f), FMath::FRandRange(0.f, 360.f), FMath::FRandRange(0.f, 360.f));
		D.AngVel = FVector3d(FMath::FRandRange(-520.f, 520.f), FMath::FRandRange(-520.f, 520.f), FMath::FRandRange(-520.f, 520.f));

		const float Roll = FMath::FRand();
		if (Roll < 0.38f)
		{
			// BMW M3 GTS Fire Orange paint splinter
			D.Scale = FVector3d(FMath::FRandRange(0.035f, 0.11f), 0.012, FMath::FRandRange(0.025f, 0.075f));
			D.Color = FLinearColor(0.86f, 0.19f, 0.02f, 1.0f);
		}
		else if (Roll < 0.78f)
		{
			// Black ABS bumper / kidney grille splinter
			D.Scale = FVector3d(FMath::FRandRange(0.055f, 0.16f), 0.018, FMath::FRandRange(0.020f, 0.055f));
			D.Color = FLinearColor(0.05f, 0.06f, 0.08f, 1.0f);
		}
		else
		{
			// Brushed aluminum bracket / radiator fragment
			D.Scale = FVector3d(FMath::FRandRange(0.025f, 0.055f), 0.018, FMath::FRandRange(0.020f, 0.045f));
			D.Color = FLinearColor(0.68f, 0.72f, 0.78f, 1.0f);
		}
	}
}

void UKineticVFXComponent::EmitWheelFX(int32 WheelIdx, const FSoftWheel& W, const FKineticSoftBodyCar& Car, const FKineticPhysicsWorld& World)
{
	if (WheelIdx < 0 || WheelIdx >= 4) return;
	const FSoftNode& Wn = Car.Nodes[W.NodeIndex];
	const double GroundY = World.GetGroundHeight(Wn.X, Wn.Z) + 0.022;

	// 1. Skidmarks & tire smoke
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

		if (FMath::FRand() < W.SkidIntensity * 0.55)
		{
			const bool bGravel = (W.Surface.Type == ESurfaceType::Gravel);
			EmitCloud(
				FVector3d(Wn.X + FMath::FRandRange(-0.09f, 0.09f), GroundY + 0.14, Wn.Z + FMath::FRandRange(-0.09f, 0.09f)),
				FVector3d(Wn.Vx * 0.15 + FMath::FRandRange(-0.55f, 0.55f), 0.55 + FMath::FRandRange(0.f, 0.6f), Wn.Vz * 0.15 + FMath::FRandRange(-0.55f, 0.55f)),
				FMath::FRandRange(1.0f, 1.6f),
				0.26, 1.35,
				bGravel ? FLinearColor(0.55f, 0.48f, 0.38f, 1.f) : FLinearColor(0.86f, 0.88f, 0.92f, 1.f),
				0.38 * W.SkidIntensity, 0.45, 1.8);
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
				bAqua ? 0.38 : 0.24, -0.5, 2.2);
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
	const double Cx = B.Pos.X + B.Forward.X * 1.45;
	const double Cz = B.Pos.Z + B.Forward.Z * 1.45;

	// 52 settled paint/bumper/aluminum splinters around crushed nose
	for (int32 K = 0; K < 52; ++K)
	{
		FDebrisShard& D = Debris[DebrisCursor];
		DebrisCursor = (DebrisCursor + 1) % MaxDebris;
		const double Ang = (static_cast<double>(K) / 52.0) * UE_DOUBLE_TWO_PI + FMath::FRandRange(-0.2f, 0.2f);
		const double Rad = FMath::FRandRange(0.72f, 3.1f);
		D.bActive = true;
		D.bSettled = true;
		D.Pos = FVector3d(Cx + FMath::Cos(Ang) * Rad, 0.018, Cz + FMath::Sin(Ang) * Rad);
		D.Vel = FVector3d::ZeroVector;
		D.Rot = FRotator(0.f, FMath::FRandRange(0.f, 360.f), 0.f);
		D.AngVel = FVector3d::ZeroVector;
		const float Roll = FMath::FRand();
		if (Roll < 0.42f)      { D.Scale = FVector3d(FMath::FRandRange(0.04f, 0.11f), 0.012, FMath::FRandRange(0.03f, 0.075f)); D.Color = FLinearColor(0.88f, 0.19f, 0.02f, 1.f); }
		else if (Roll < 0.80f) { D.Scale = FVector3d(FMath::FRandRange(0.055f, 0.15f), 0.016, FMath::FRandRange(0.02f, 0.05f)); D.Color = FLinearColor(0.05f, 0.06f, 0.08f, 1.f); }
		else                   { D.Scale = FVector3d(FMath::FRandRange(0.025f, 0.055f), 0.016, FMath::FRandRange(0.02f, 0.045f)); D.Color = FLinearColor(0.70f, 0.74f, 0.80f, 1.f); }
	}

	// 32 glittering tempered glass crystals around front & side windows
	for (int32 K = 0; K < 32; ++K)
	{
		FDebrisShard& G = GlassDebris[GlassDebrisCursor];
		GlassDebrisCursor = (GlassDebrisCursor + 1) % MaxGlassDebris;
		const double Ang = (static_cast<double>(K) / 32.0) * UE_DOUBLE_TWO_PI + FMath::FRandRange(-0.25f, 0.25f);
		const double Rad = FMath::FRandRange(0.65f, 2.5f);
		G.bActive = true;
		G.bSettled = true;
		G.Pos = FVector3d(Cx + FMath::Cos(Ang) * Rad, 0.014, Cz + FMath::Sin(Ang) * Rad);
		G.Vel = FVector3d::ZeroVector;
		G.Rot = FRotator(0.f, FMath::FRandRange(0.f, 360.f), 0.f);
		G.Scale = FVector3d(FMath::FRandRange(0.018f, 0.038f), 0.010, FMath::FRandRange(0.015f, 0.032f));
		G.Color = FLinearColor(0.84f, 0.94f, 1.0f, 0.78f);
	}

	// Anchor glossy glycol coolant/oil puddle under crushed radiator
	bPuddleAnchored = true;
	PuddlePosSim = FVector3d(Cx + B.Left.X * 0.12, World.GetGroundHeight(Cx, Cz) + 0.016, Cz + B.Left.Z * 0.12);
	PuddleRadius = 0.88;
	if (CoolantPuddleMesh)
	{
		CoolantPuddleMesh->SetVisibility(true);
		CoolantPuddleMesh->SetWorldLocation(SimToUE(PuddlePosSim.X, PuddlePosSim.Y, PuddlePosSim.Z));
		const float S = static_cast<float>(0.25 + PuddleRadius * 0.85);
		CoolantPuddleMesh->SetWorldScale3D(FVector(S * 1.25f, S * 1.15f, 1.f));
	}

	// Pre-seed billowing radiator steam + dark V8 oil smoke plume so Showcase looks immediately alive!
	if (const FSoftNode* Rad = Car.FindNode(TEXT("f05_tm")))
	{
		const FSoftNode* Eng = Car.FindNode(TEXT("engine"));
		const double Rx = Eng ? (Rad->X + Eng->X) * 0.5 : Rad->X;
		const double Ry = Eng ? FMath::Max(Rad->Y, Eng->Y) + 0.12 : Rad->Y + 0.12;
		const double Rz = Eng ? (Rad->Z + Eng->Z) * 0.5 : Rad->Z;
		for (int32 K = 0; K < 22; ++K)
		{
			const double H = static_cast<double>(K) / 22.0;
			const bool bDarkSmoke = (K % 3 == 0);
			EmitCloud(
				FVector3d(Rx + H * 0.35 + FMath::FRandRange(-0.24f, 0.24f), Ry + H * 1.65, Rz + FMath::FRandRange(-0.22f, 0.22f)),
				FVector3d(0.35 + FMath::FRandRange(-0.3f, 0.3f), 1.05 + FMath::FRandRange(0.f, 0.65f), FMath::FRandRange(-0.3f, 0.3f)),
				FMath::FRandRange(1.2f, 2.2f),
				0.32 + H * 0.55, 1.85,
				bDarkSmoke ? FLinearColor(0.16f, 0.18f, 0.22f, 1.f) : FLinearColor(0.95f, 0.97f, 1.0f, 1.f),
				bDarkSmoke ? 0.52 : 0.58, 0.88, 1.25);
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

	// 1. Continuous ruptured radiator steam + V8 dark oil smoke + spreading coolant puddle
	if (Car.bRadiatorDamaged)
	{
		const FSoftNode* Rad = Car.FindNode(TEXT("f05_tm"));
		const FSoftNode* Eng = Car.FindNode(TEXT("engine"));
		if (Rad && Eng)
		{
			const double Rx = (Rad->X + Eng->X) * 0.5;
			const double Ry = FMath::Max(Rad->Y, Eng->Y) + 0.10;
			const double Rz = (Rad->Z + Eng->Z) * 0.5;

			if (FMath::FRand() < FMath::Min(0.95, Dt * 36.0))
			{
				EmitCloud(
					FVector3d(Rx + FMath::FRandRange(-0.24f, 0.24f), Ry + 0.04, Rz + FMath::FRandRange(-0.20f, 0.20f)),
					FVector3d(0.45 + FMath::FRandRange(-0.4f, 0.4f), 1.25 + FMath::FRandRange(0.f, 0.9f), FMath::FRandRange(-0.35f, 0.35f)),
					FMath::FRandRange(1.6f, 2.5f),
					0.30, 1.85,
					FLinearColor(0.95f, 0.97f, 1.0f, 1.f),
					0.56, 0.92, 1.28);
			}

			if (!Car.bEngineAlive && FMath::FRand() < FMath::Min(0.65, Dt * 18.0))
			{
				EmitCloud(
					FVector3d(Eng->X + FMath::FRandRange(-0.18f, 0.18f), Eng->Y + 0.18, Eng->Z + FMath::FRandRange(-0.18f, 0.18f)),
					FVector3d(0.55 + FMath::FRandRange(-0.3f, 0.3f), 1.10 + FMath::FRandRange(0.f, 0.8f), FMath::FRandRange(-0.3f, 0.3f)),
					FMath::FRandRange(1.9f, 2.8f),
					0.28, 1.95,
					FLinearColor(0.16f, 0.18f, 0.22f, 1.f),
					0.50, 0.82, 1.20);
			}

			if (Car.SpeedKmh < 12.0 && CoolantPuddleMesh)
			{
				if (!bPuddleAnchored)
				{
					bPuddleAnchored = true;
					CoolantPuddleMesh->SetVisibility(true);
					const double Px = Rx + Car.Basis.Forward.X * 0.38;
					const double Pz = Rz + Car.Basis.Forward.Z * 0.38;
					PuddlePosSim = FVector3d(Px, World.GetGroundHeight(Px, Pz) + 0.016, Pz);
					CoolantPuddleMesh->SetWorldLocation(SimToUE(PuddlePosSim.X, PuddlePosSim.Y, PuddlePosSim.Z));
				}
				PuddleRadius = FMath::Min(1.0, PuddleRadius + Dt * 0.28);
				const float S = static_cast<float>(0.25 + PuddleRadius * 0.85);
				CoolantPuddleMesh->SetWorldScale3D(FVector(S * 1.2f, S * 1.1f, 1.f));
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

		S.Vel.Y -= 13.8 * Dt;
		const double Drag = FMath::Exp(-2.1 * Dt);
		S.Vel.X *= Drag;
		S.Vel.Z *= Drag;
		S.Pos += S.Vel * Dt;

		const double Gh = World.GetGroundHeight(S.Pos.X, S.Pos.Z);
		if (S.Pos.Y < Gh + 0.022)
		{
			const double PreVy = S.Vel.Y;
			S.Pos.Y = Gh + 0.022;
			S.Vel.Y = FMath::Abs(PreVy) * 0.42;
			S.Vel.X *= 0.80;
			S.Vel.Z *= 0.80;
			if (!S.bHasSplit && FMath::Sqrt(S.Vel.X * S.Vel.X + PreVy * PreVy + S.Vel.Z * S.Vel.Z) > 4.5)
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
		const float StreakCm = static_cast<float>(FMath::Clamp(Spd * 0.042, 0.06, 0.90) * (0.45 + 0.55 * T) * 100.0);
		const float HalfW = static_cast<float>(S.Thickness * (0.75 + 0.35 * T) * 65.0);

		const FVector TailUE = HeadUE - VelDir * StreakCm;
		const int32 Base = Verts.Num();
		Verts.Add(TailUE - Side * HalfW);
		Verts.Add(HeadUE - Side * HalfW);
		Verts.Add(HeadUE + Side * HalfW);
		Verts.Add(TailUE + Side * HalfW);
		Norms.Add(QuadN); Norms.Add(QuadN); Norms.Add(QuadN); Norms.Add(QuadN);
		UVs.Add(FVector2D(0.f, 0.f)); UVs.Add(FVector2D(1.f, 0.f)); UVs.Add(FVector2D(1.f, 1.f)); UVs.Add(FVector2D(0.f, 1.f));

		// Blackbody thermal cooling: brilliant white-gold -> hot amber -> cherry red ember
		const float R = static_cast<float>(1.0);
		const float G = static_cast<float>(0.24 + 0.72 * FMath::Pow(T, 1.15));
		const float B = static_cast<float>(0.04 + 0.52 * FMath::Pow(T, 2.2));
		const float A = static_cast<float>(FMath::Pow(T, 0.6));
		const FLinearColor Col(R, G, B, A);
		Colors.Add(Col); Colors.Add(Col); Colors.Add(Col); Colors.Add(Col);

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

		C.Vel.Y += C.Buoyancy * Dt;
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
		const float FadeIn = static_cast<float>(FMath::Min(1.0, Age * 5.5));
		const float FadeOut = static_cast<float>(FMath::Pow(1.0 - Age, 1.45));
		const float Opacity = FMath::Clamp(static_cast<float>(C.MaxOpacity) * FadeIn * FadeOut, 0.f, 0.95f);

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

	// Build batched irregular 3D prism shards (6 verts, 8 tris per shard — super fast & crisp shadows!)
	TArray<FVector> Verts, Norms;
	TArray<int32> Tris;
	TArray<FVector2D> UVs;
	TArray<FLinearColor> Colors;
	Verts.Reserve(Pool.Num() * 6);

	for (const FDebrisShard& D : Pool)
	{
		if (!D.bActive) continue;
		const FVector CenterUE = SimToUE(D.Pos.X, D.Pos.Y, D.Pos.Z);
		const FQuat Q = D.Rot.Quaternion();
		const float Hx = static_cast<float>(D.Scale.Z * 100.0);
		const float Hy = static_cast<float>(D.Scale.X * 100.0);
		const float Hz = static_cast<float>(D.Scale.Y * 100.0);

		const FVector LocalPts[6] = {
			FVector( Hx * 1.15f,  0.f,        Hz * 0.35f),
			FVector(-Hx * 0.95f,  Hy * 0.85f, 0.f),
			FVector(-Hx * 0.70f, -Hy * 0.95f, Hz * 0.15f),
			FVector( 0.f,         0.f,        Hz * (bIsCrystal ? 1.4f : 1.0f)),
			FVector( 0.f,         0.f,       -Hz),
			FVector( Hx * 0.35f,  Hy * 0.65f, -Hz * 0.25f)
		};

		const int32 Base = Verts.Num();
		for (int32 K = 0; K < 6; ++K)
		{
			const FVector W = Q.RotateVector(LocalPts[K]);
			Verts.Add(CenterUE + W);
			Norms.Add(W.GetSafeNormal());
			UVs.Add(FVector2D(K & 1 ? 1.f : 0.f, K > 2 ? 1.f : 0.f));
			Colors.Add(D.Color);
		}
		const int32 ShardFaces[18] = {
			0, 3, 1,  1, 3, 2,  2, 3, 0,
			0, 1, 4,  1, 2, 4,  2, 0, 4
		};
		for (int32 F = 0; F < 18; ++F) Tris.Add(Base + ShardFaces[F]);
	}

	TArray<FProcMeshTangent> EmptyTan;
	Comp->CreateMeshSection_LinearColor(0, Verts, Tris, Norms, UVs, Colors, EmptyTan, false);
	if (Mat) Comp->SetMaterial(0, Mat);
	bCreated = true;
}
