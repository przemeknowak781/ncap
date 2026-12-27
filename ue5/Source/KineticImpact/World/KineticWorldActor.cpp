#include "KineticWorldActor.h"
#include "KineticVFXComponent.h"
#include "Vehicle/KineticCarActor.h"
#include "Camera/CameraComponent.h"

#include "ProceduralMeshComponent.h"
#include "Components/TextRenderComponent.h"
#include "Components/DirectionalLightComponent.h"
#include "Engine/DirectionalLight.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "DrawDebugHelpers.h"
#include "EngineUtils.h"

using namespace KineticSim;

namespace
{
	void AppendBoxUE(
		TArray<FVector>& Verts,
		TArray<int32>& Tris,
		TArray<FVector>& Normals,
		TArray<FVector2D>& UVs,
		TArray<FLinearColor>& Colors,
		const FVector& MinUE,
		const FVector& MaxUE,
		const FLinearColor& Col)
	{
		auto EmitQuad = [&](const FVector& P0, const FVector& P1, const FVector& P2, const FVector& P3, const FVector& N, float TileU, float TileV)
		{
			const int32 Base = Verts.Num();
			Verts.Add(P0); Verts.Add(P1); Verts.Add(P2); Verts.Add(P3);
			Normals.Add(N); Normals.Add(N); Normals.Add(N); Normals.Add(N);
			UVs.Add(FVector2D(0, 0)); UVs.Add(FVector2D(TileU, 0)); UVs.Add(FVector2D(TileU, TileV)); UVs.Add(FVector2D(0, TileV));
			Colors.Add(Col); Colors.Add(Col); Colors.Add(Col); Colors.Add(Col);
			// CW outward winding for UE
			Tris.Add(Base + 0); Tris.Add(Base + 2); Tris.Add(Base + 1);
			Tris.Add(Base + 0); Tris.Add(Base + 3); Tris.Add(Base + 2);
		};

		const FVector Sz = MaxUE - MinUE;
		const float Tx = FMath::Max(1.f, Sz.X / 200.f);
		const float Ty = FMath::Max(1.f, Sz.Y / 200.f);
		const float Tz = FMath::Max(1.f, Sz.Z / 200.f);

		// Top (+Z)
		EmitQuad(FVector(MinUE.X, MinUE.Y, MaxUE.Z), FVector(MaxUE.X, MinUE.Y, MaxUE.Z), FVector(MaxUE.X, MaxUE.Y, MaxUE.Z), FVector(MinUE.X, MaxUE.Y, MaxUE.Z), FVector::UpVector, Tx, Ty);
		// Bottom (-Z)
		EmitQuad(FVector(MinUE.X, MaxUE.Y, MinUE.Z), FVector(MaxUE.X, MaxUE.Y, MinUE.Z), FVector(MaxUE.X, MinUE.Y, MinUE.Z), FVector(MinUE.X, MinUE.Y, MinUE.Z), FVector::DownVector, Tx, Ty);
		// Front (-X facing approaching car!)
		EmitQuad(FVector(MinUE.X, MaxUE.Y, MinUE.Z), FVector(MinUE.X, MinUE.Y, MinUE.Z), FVector(MinUE.X, MinUE.Y, MaxUE.Z), FVector(MinUE.X, MaxUE.Y, MaxUE.Z), -FVector::ForwardVector, Ty, Tz);
		// Back (+X)
		EmitQuad(FVector(MaxUE.X, MinUE.Y, MinUE.Z), FVector(MaxUE.X, MaxUE.Y, MinUE.Z), FVector(MaxUE.X, MaxUE.Y, MaxUE.Z), FVector(MaxUE.X, MinUE.Y, MaxUE.Z), FVector::ForwardVector, Ty, Tz);
		// Left (-Y)
		EmitQuad(FVector(MinUE.X, MinUE.Y, MinUE.Z), FVector(MaxUE.X, MinUE.Y, MinUE.Z), FVector(MaxUE.X, MinUE.Y, MaxUE.Z), FVector(MinUE.X, MinUE.Y, MaxUE.Z), -FVector::RightVector, Tx, Tz);
		// Right (+Y)
		EmitQuad(FVector(MaxUE.X, MaxUE.Y, MinUE.Z), FVector(MinUE.X, MaxUE.Y, MinUE.Z), FVector(MinUE.X, MaxUE.Y, MaxUE.Z), FVector(MaxUE.X, MaxUE.Y, MaxUE.Z), FVector::RightVector, Tx, Tz);
	}

	void AppendQuadUE(
		TArray<FVector>& Verts,
		TArray<int32>& Tris,
		TArray<FVector>& Normals,
		TArray<FVector2D>& UVs,
		TArray<FLinearColor>& Colors,
		const FVector& P0, const FVector& P1, const FVector& P2, const FVector& P3,
		const FVector& Normal, const FLinearColor& Col, float TileU = 1.f, float TileV = 1.f)
	{
		const int32 Base = Verts.Num();
		Verts.Add(P0); Verts.Add(P1); Verts.Add(P2); Verts.Add(P3);
		Normals.Add(Normal); Normals.Add(Normal); Normals.Add(Normal); Normals.Add(Normal);
		UVs.Add(FVector2D(0, 0)); UVs.Add(FVector2D(TileU, 0)); UVs.Add(FVector2D(TileU, TileV)); UVs.Add(FVector2D(0, TileV));
		Colors.Add(Col); Colors.Add(Col); Colors.Add(Col); Colors.Add(Col);
		Tris.Add(Base + 0); Tris.Add(Base + 2); Tris.Add(Base + 1);
		Tris.Add(Base + 0); Tris.Add(Base + 3); Tris.Add(Base + 2);
	}
}

AKineticWorldActor::AKineticWorldActor()
{
	PrimaryActorTick.bCanEverTick = true;

	RootScene = CreateDefaultSubobject<USceneComponent>(TEXT("RootScene"));
	SetRootComponent(RootScene);

	GroundMesh = CreateDefaultSubobject<UProceduralMeshComponent>(TEXT("GroundMesh"));
	GroundMesh->SetupAttachment(RootScene);
	GroundMesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);

	ScenarioStaticMesh = CreateDefaultSubobject<UProceduralMeshComponent>(TEXT("ScenarioStaticMesh"));
	ScenarioStaticMesh->SetupAttachment(RootScene);
	ScenarioStaticMesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	ScenarioStaticMesh->SetCastShadow(true);

	HoneycombMesh = CreateDefaultSubobject<UProceduralMeshComponent>(TEXT("HoneycombMesh"));
	HoneycombMesh->SetupAttachment(RootScene);
	HoneycombMesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	HoneycombMesh->SetCastShadow(true);

	SurfaceZoneMesh = CreateDefaultSubobject<UProceduralMeshComponent>(TEXT("SurfaceZoneMesh"));
	SurfaceZoneMesh->SetupAttachment(RootScene);
	SurfaceZoneMesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);

	RoadMarkingMesh = CreateDefaultSubobject<UProceduralMeshComponent>(TEXT("RoadMarkingMesh"));
	RoadMarkingMesh->SetupAttachment(RootScene);
	RoadMarkingMesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);

	TreelineMesh = CreateDefaultSubobject<UProceduralMeshComponent>(TEXT("TreelineMesh"));
	TreelineMesh->SetupAttachment(RootScene);
	TreelineMesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	TreelineMesh->SetCastShadow(true);

	VFXComp = CreateDefaultSubobject<UKineticVFXComponent>(TEXT("VFXComp"));
	VFXComp->SetupAttachment(RootScene);
}

void AKineticWorldActor::BeginPlay()
{
	Super::BeginPlay();
	InitMaterials();
	BuildBaseGround();
	BuildPerimeterTreeline();
	if (VFXComp) VFXComp->InitializeVFX(this);
	ApplyLightingPreset();
}

void AKineticWorldActor::InitMaterials()
{
	UMaterialInterface* BaseMat = LoadObject<UMaterialInterface>(nullptr, TEXT("/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial"));
	UMaterialInterface* AsphaltMat = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Materials/M_Asphalt_Master.M_Asphalt_Master"));
	UMaterialInterface* ConcreteMat = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Materials/M_Concrete_Master.M_Concrete_Master"));
	UMaterialInterface* HazardMat = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Materials/M_HazardBarrier_Master.M_HazardBarrier_Master"));
	UMaterialInterface* WetMat = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Materials/M_WetSurface_Master.M_WetSurface_Master"));
	UMaterialInterface* HoneycombMat = LoadObject<UMaterialInterface>(nullptr, TEXT("/Game/Materials/M_Honeycomb_Master.M_Honeycomb_Master"));

	auto MakeColMID = [this, BaseMat](UMaterialInterface* Preferred, const FLinearColor& Col) -> UMaterialInstanceDynamic*
	{
		UMaterialInterface* Src = Preferred ? Preferred : BaseMat;
		if (!Src) return nullptr;
		UMaterialInstanceDynamic* MID = UMaterialInstanceDynamic::Create(Src, this);
		if (MID)
		{
			MID->SetVectorParameterValue(TEXT("Color"), Col);
			MID->SetVectorParameterValue(TEXT("BaseColor"), Col);
		}
		return MID;
	};

	AsphaltMID   = MakeColMID(AsphaltMat,  FLinearColor(0.24f, 0.25f, 0.28f, 1.f));
	ConcreteMID  = MakeColMID(ConcreteMat, FLinearColor(0.62f, 0.64f, 0.68f, 1.f));
	HazardMID    = MakeColMID(HazardMat ? HazardMat : ConcreteMat, FLinearColor(0.95f, 0.72f, 0.04f, 1.f));
	HoneycombMID = MakeColMID(HoneycombMat, FLinearColor(1.0f, 1.0f, 1.0f, 1.f));
	SteelPoleMID = MakeColMID(BaseMat,     FLinearColor(0.85f, 0.68f, 0.06f, 1.f));
	WetMID       = MakeColMID(WetMat,      FLinearColor(0.08f, 0.14f, 0.22f, 1.f));
	WaterMID     = MakeColMID(WetMat,      FLinearColor(0.04f, 0.28f, 0.45f, 1.f));
	IceMID       = MakeColMID(WetMat,      FLinearColor(0.55f, 0.78f, 0.90f, 1.f));
	GravelMID    = MakeColMID(BaseMat,     FLinearColor(0.38f, 0.34f, 0.30f, 1.f));
	MarkingMID   = MakeColMID(BaseMat,     FLinearColor(0.95f, 0.96f, 0.98f, 1.f));
	ConeMID      = MakeColMID(BaseMat,     FLinearColor(0.96f, 0.36f, 0.04f, 1.f));
	FoliageMID   = MakeColMID(HoneycombMat ? HoneycombMat : BaseMat, FLinearColor(1.f, 1.f, 1.f, 1.f));
}

void AKineticWorldActor::BuildBaseGround()
{
	GroundMesh->ClearAllMeshSections();
	TArray<FVector> V, N;
	TArray<int32> T;
	TArray<FVector2D> UV;
	TArray<FLinearColor> C;
	TArray<FProcMeshTangent> EmptyTan;

	// 520m x 520m asphalt proving ground plane at Z = 0
	const float H = 26000.f;
	AppendQuadUE(V, T, N, UV, C,
		FVector(-H, -H, 0.f), FVector(H, -H, 0.f), FVector(H, H, 0.f), FVector(-H, H, 0.f),
		FVector::UpVector, FLinearColor(0.22f, 0.23f, 0.26f), 64.f, 64.f);

	GroundMesh->CreateMeshSection_LinearColor(0, V, T, N, UV, C, EmptyTan, false);
	if (AsphaltMID) GroundMesh->SetMaterial(0, AsphaltMID);
}

void AKineticWorldActor::BuildPerimeterTreeline()
{
	if (!TreelineMesh) return;
	TreelineMesh->ClearAllMeshSections();

	// Stylized 3D layered spruce conifers ringing the Euro NCAP proving ground (port of TrackDetail.js addTreeline)
	TArray<FVector> V, N;
	TArray<int32> T;
	TArray<FVector2D> UV;
	TArray<FLinearColor> C;
	FRandomStream Rand(461);

	auto AppendCone = [&](const FVector& BaseUE, float Radius, float Height, int32 Segs, const FLinearColor& Col)
	{
		const int32 ApexIdx = V.Num();
		V.Add(BaseUE + FVector(0, 0, Height));
		N.Add(FVector::UpVector);
		UV.Add(FVector2D(0.5f, 1.f));
		C.Add(Col * 1.18f);

		const int32 RingBase = V.Num();
		for (int32 I = 0; I <= Segs; ++I)
		{
			const float Ang = (static_cast<float>(I) / Segs) * UE_TWO_PI;
			const float Cx = FMath::Cos(Ang), Sy = FMath::Sin(Ang);
			V.Add(BaseUE + FVector(Cx * Radius, Sy * Radius, 0.f));
			N.Add(FVector(Cx, Sy, 0.45f).GetSafeNormal());
			UV.Add(FVector2D(static_cast<float>(I) / Segs, 0.f));
			C.Add(Col);
		}
		for (int32 I = 0; I < Segs; ++I)
		{
			T.Add(ApexIdx); T.Add(RingBase + I + 1); T.Add(RingBase + I);
		}
	};

	for (int32 I = 0; I < 190; ++I)
	{
		const float A = Rand.FRandRange(0.f, UE_TWO_PI);
		const float R = 132.f + 78.f * Rand.FRand();
		const float H = (7.f + 15.f * Rand.FRand()) * (0.89f + 0.22f * FMath::Sin(9.f * A));
		const FVector BaseUE = SimToUE(R * FMath::Cos(A), 0.0, 25.0 + R * FMath::Sin(A));
		const float Shade = 0.65f + 0.35f * Rand.FRand();
		const FLinearColor Bark(0.09f * Shade, 0.065f * Shade, 0.045f * Shade, 1.f);
		const FLinearColor Leaf1(0.055f * Shade, 0.145f * Shade, 0.075f * Shade, 1.f);
		const FLinearColor Leaf2(0.075f * Shade, 0.185f * Shade, 0.095f * Shade, 1.f);

		// Trunk + 3 tiered evergreen spruce boughs
		AppendCone(BaseUE, H * 6.f, H * 45.f, 5, Bark);
		AppendCone(BaseUE + FVector(0, 0, H * 18.f), H * 26.f, H * 44.f, 6, Leaf1);
		AppendCone(BaseUE + FVector(0, 0, H * 42.f), H * 21.f, H * 40.f, 6, Leaf2);
		AppendCone(BaseUE + FVector(0, 0, H * 65.f), H * 14.f, H * 36.f, 6, Leaf1 * 1.15f);
	}

	TArray<FProcMeshTangent> EmptyTan;
	TreelineMesh->CreateMeshSection_LinearColor(0, V, T, N, UV, C, EmptyTan, false);
	if (FoliageMID) TreelineMesh->SetMaterial(0, FoliageMID);
}

void AKineticWorldActor::ClearVisuals()
{
	ScenarioStaticMesh->ClearAllMeshSections();
	HoneycombMesh->ClearAllMeshSections();
	SurfaceZoneMesh->ClearAllMeshSections();
	RoadMarkingMesh->ClearAllMeshSections();
	LastHoneycombRevision = -1;
	bHoneycombMeshBuilt = false;
	HoneycombRestLocal.Reset();
	HoneycombTrisUE.Reset();

	for (UProceduralMeshComponent* CM : ConeMeshes)
	{
		if (CM) CM->DestroyComponent();
	}
	ConeMeshes.Reset();

	for (UTextRenderComponent* TR : SignTexts)
	{
		if (TR) TR->DestroyComponent();
	}
	SignTexts.Reset();

	if (VFXComp) VFXComp->ClearAll();
}

void AKineticWorldActor::AddRoadMarkings(double ZStart, double ZEnd, double HalfWidth)
{
	TArray<FVector> V, N;
	TArray<int32> T;
	TArray<FVector2D> UV;
	TArray<FLinearColor> C;
	TArray<FProcMeshTangent> EmptyTan;

	const FLinearColor White(0.95f, 0.96f, 0.98f);
	const FLinearColor Red(0.92f, 0.15f, 0.12f);

	// Left & right solid edge lines
	for (double Side : { -HalfWidth, HalfWidth })
	{
		const FVector P0 = SimToUE(Side - 0.10, 0.012, ZStart);
		const FVector P1 = SimToUE(Side - 0.10, 0.012, ZEnd);
		const FVector P2 = SimToUE(Side + 0.10, 0.012, ZEnd);
		const FVector P3 = SimToUE(Side + 0.10, 0.012, ZStart);
		AppendQuadUE(V, T, N, UV, C, P0, P1, P2, P3, FVector::UpVector, White);
	}

	// Dashed center lane divider
	for (double Z = ZStart; Z < ZEnd; Z += 6.0)
	{
		const double Z1 = FMath::Min(Z + 3.0, ZEnd);
		AppendQuadUE(V, T, N, UV, C,
			SimToUE(-0.08, 0.012, Z), SimToUE(-0.08, 0.012, Z1),
			SimToUE( 0.08, 0.012, Z1), SimToUE( 0.08, 0.012, Z),
			FVector::UpVector, White);
	}

	// Braking line if active
	if (PhysicsWorld.bHasBrakingLine)
	{
		AppendQuadUE(V, T, N, UV, C,
			SimToUE(PhysicsWorld.BrakingLineXMin, 0.018, PhysicsWorld.BrakingLineZ - 0.35),
			SimToUE(PhysicsWorld.BrakingLineXMin, 0.018, PhysicsWorld.BrakingLineZ + 0.35),
			SimToUE(PhysicsWorld.BrakingLineXMax, 0.018, PhysicsWorld.BrakingLineZ + 0.35),
			SimToUE(PhysicsWorld.BrakingLineXMax, 0.018, PhysicsWorld.BrakingLineZ - 0.35),
			FVector::UpVector, Red);
	}

	RoadMarkingMesh->CreateMeshSection_LinearColor(0, V, T, N, UV, C, EmptyTan, false);
	if (MarkingMID) RoadMarkingMesh->SetMaterial(0, MarkingMID);
}

void AKineticWorldActor::BuildCrashCorridorForShowcase()
{
	PhysicsWorld.Clear();
	PhysicsWorld.AddConcreteBarrier(0.0, 67.2, 10.0, 2.4, 2.4, true, TEXT("wall"));
}

void AKineticWorldActor::LoadScenario(EKineticScenario Scenario)
{
	CurrentScenario = Scenario;
	PhysicsWorld.Clear();
	ClearVisuals();
	CurrentActions.Reset();

	switch (Scenario)
	{
	case EKineticScenario::CrashCompare:
	{
		CurrentScenarioTitle = TEXT("1 · Zderzenie 50 vs 90 km/h · wybor bariery");
		CurrentScenarioDesc = TEXT("F1-F7: test predkosci | B: 100% sztywna / 40% offset / 40% Honeycomb UN R94");
		const double Speeds[7] = { 30.0, 50.0, 56.0, 64.4, 70.0, 90.0, 120.0 };
		for (int32 I = 0; I < 7; ++I)
		{
			FScenarioActionDef A;
			A.Label = FString::Printf(TEXT("%.1f km/h"), Speeds[I]);
			A.SpeedKmh = Speeds[I];
			CurrentActions.Add(A);
		}

		for (int32 Z = 0; Z <= 60; Z += 10)
		{
			const int32 Rem = 64 - Z;
			if (Rem >= 0 && Rem <= 60)
			{
				PhysicsWorld.AddSignboard(6.5, Z, FString::Printf(TEXT("%dm"), Rem), FLinearColor(0.06f, 0.09f, 0.16f), FLinearColor(0.96f, 0.62f, 0.04f));
			}
		}

		if (BarrierMode == EKineticBarrierMode::OffsetRigid40 || BarrierMode == EKineticBarrierMode::Honeycomb40)
		{
			const bool bHC = (BarrierMode == EKineticBarrierMode::Honeycomb40);
			const double Edge = 0.1 * 1.84;
			const double Backing = 66.0 + (bHC ? 0.54 : 0.0);
			PhysicsWorld.AddConcreteBarrier(1.35 + Edge, Backing + 1.2, 2.7, 2.2, 2.4, true, TEXT("wall"));
			if (bHC) PhysicsWorld.AddHoneycomb(Edge, Backing);
			PhysicsWorld.AddSignboard(-4.2, 65.5, bHC ? TEXT("40% HONEYCOMB") : TEXT("OFFSET 40%"), FLinearColor(0.48f, 0.17f, 0.07f), FLinearColor(0.98f, 0.45f, 0.09f));
		}
		else
		{
			PhysicsWorld.AddConcreteBarrier(0.0, 67.2, 10.0, 2.4, 2.4, true, TEXT("wall"));
		}

		PhysicsWorld.AddConcreteBarrier(9.5, 20.0, 0.8, 1.0, 120.0, false, TEXT("guardrail"));
		PhysicsWorld.AddConcreteBarrier(-9.5, 20.0, 0.8, 1.0, 120.0, false, TEXT("guardrail"));
		AddRoadMarkings(-40.0, 80.0, 5.0);

		if (RegisteredCar) RegisteredCar->ResetCar(FVector(0.0, 0.03, -8.0), 0.0);
		break;
	}

	case EKineticScenario::WetBraking:
	{
		CurrentScenarioTitle = TEXT("2 · Hamowanie awaryjne: Suche vs Mokre i ABS");
		CurrentScenarioDesc = TEXT("Lewy pas: suche (mu=1.02), prawy pas: mokre (mu=0.56). Hamuj (S) na czerwonej linii! K: ABS");
		CurrentActions.Add({ TEXT("70 km/h Suche"), 70.0, TEXT("dry") });
		CurrentActions.Add({ TEXT("70 km/h Mokre"), 70.0, TEXT("wet") });
		CurrentActions.Add({ TEXT("90 km/h Mokre"), 90.0, TEXT("wet") });

		PhysicsWorld.AddSurfaceZone(-6.2, -0.1, -60.0, 110.0, ESurfaceType::Wet, 0.56, TEXT("MOKRY ASFALT"), FLinearColor(0.11f, 0.22f, 0.37f), 0.14f);
		PhysicsWorld.AddSignboard(7.8, -10.0, TEXT("SUCHE mu=1.02"), FLinearColor(0.08f, 0.32f, 0.18f), FLinearColor(0.13f, 0.77f, 0.36f));
		PhysicsWorld.AddSignboard(-7.8, -10.0, TEXT("MOKRE mu=0.56"), FLinearColor(0.05f, 0.29f, 0.43f), FLinearColor(0.22f, 0.74f, 0.97f));
		PhysicsWorld.SetBrakingLine(-6.2, 6.2, 10.0);
		PhysicsWorld.AddSignboard(7.5, 10.0, TEXT("HAMUJ! 0m"), FLinearColor(0.6f, 0.1f, 0.1f), FLinearColor(0.95f, 0.26f, 0.26f));

		for (int32 D = 10; D <= 60; D += 10)
		{
			PhysicsWorld.AddSignboard(7.5, 10.0 + D, FString::Printf(TEXT("%dm"), D), FLinearColor(0.06f, 0.09f, 0.16f), FLinearColor(0.22f, 0.74f, 0.97f));
		}
		PhysicsWorld.AddConcreteBarrier(3.0, 49.0, 3.2, 1.35, 1.0, true, TEXT("wall"));
		PhysicsWorld.AddConcreteBarrier(-3.0, 49.0, 3.2, 1.35, 1.0, true, TEXT("wall"));
		for (double Z = 20.0; Z <= 44.0; Z += 8.0) PhysicsWorld.AddCone(0.0, Z);
		AddRoadMarkings(-60.0, 110.0, 6.0);

		if (RegisteredCar) RegisteredCar->ResetCar(FVector(-3.0, 0.03, -38.0), 0.0);
		break;
	}

	case EKineticScenario::Aquaplaning:
	{
		CurrentScenarioTitle = TEXT("3 · Aquaplaning — utrata kontaktu opon z asfaltem");
		CurrentScenarioDesc = TEXT("N: Nowe 8mm vs Lyse 1.6mm. Na lysych oponach poduszka wodna juz przy 52 km/h!");
		CurrentActions.Add({ TEXT("Wjazd 55 km/h"), 55.0, NAME_None });
		CurrentActions.Add({ TEXT("Wjazd 80 km/h"), 80.0, NAME_None });
		CurrentActions.Add({ TEXT("Wjazd 105 km/h"), 105.0, NAME_None });

		PhysicsWorld.AddSurfaceZone(-5.8, 5.8, -10.0, 16.0, ESurfaceType::Wet, 0.56, TEXT("MOKRY ASFALT"), FLinearColor(0.11f, 0.22f, 0.37f), 0.15f);
		PhysicsWorld.AddSurfaceZone(-5.8, 5.8, 16.0, 76.0, ESurfaceType::Water, 0.45, TEXT("KALUZA · AQUAPLANING"), FLinearColor(0.05f, 0.65f, 0.91f), 0.05f);
		PhysicsWorld.AddSignboard(7.6, 16.0, TEXT("WODA!"), FLinearColor(0.01f, 0.41f, 0.63f), FLinearColor(0.22f, 0.74f, 0.97f));
		PhysicsWorld.AddSignboard(7.6, 52.0, TEXT("ZAKRET <-"), FLinearColor(0.47f, 0.21f, 0.06f), FLinearColor(0.96f, 0.62f, 0.04f));
		PhysicsWorld.AddConcreteBarrier(-6.8, 66.0, 1.0, 1.2, 46.0, false, TEXT("guardrail"));
		PhysicsWorld.AddConcreteBarrier(-1.5, 86.0, 12.0, 1.5, 1.4, true, TEXT("wall"));
		for (int32 I = 0; I < 6; ++I)
		{
			PhysicsWorld.AddCone(5.5 + I * 2.2, 62.0 + I * 5.2);
			PhysicsWorld.AddCone(-2.0 + I * 2.2, 68.0 + I * 5.2);
		}
		AddRoadMarkings(-50.0, 120.0, 5.5);

		if (RegisteredCar) RegisteredCar->ResetCar(FVector(0.0, 0.03, -26.0), 0.0);
		break;
	}

	case EKineticScenario::MooseTest:
	{
		CurrentScenarioTitle = TEXT("4 · Test Losia (ISO 3888-2) — Wychyl i rola ESP");
		CurrentScenarioDesc = TEXT("Omin przeszkode slalomem na sliskim asfalcie i czarnym lodzie (mu=0.24). J: ESP WL/WYL");
		CurrentActions.Add({ TEXT("Podejscie 65 km/h"), 65.0, NAME_None });
		CurrentActions.Add({ TEXT("Podejscie 80 km/h"), 80.0, NAME_None });
		CurrentActions.Add({ TEXT("Podejscie 95 km/h"), 95.0, NAME_None });

		PhysicsWorld.AddSurfaceZone(-7.0, 7.0, 14.0, 72.0, ESurfaceType::Wet, 0.58, TEXT("SLISKI ASFALT"), FLinearColor(0.11f, 0.22f, 0.37f), 0.14f);
		PhysicsWorld.AddSurfaceZone(-6.0, 1.0, 36.0, 56.0, ESurfaceType::Ice, 0.24, TEXT("CZARNY LOD"), FLinearColor(0.73f, 0.90f, 0.99f), 0.06f);
		PhysicsWorld.AddSignboard(-8.5, 42.0, TEXT("LOD mu=0.24"), FLinearColor(0.08f, 0.31f, 0.39f), FLinearColor(0.13f, 0.83f, 0.93f));

		for (double Z = 4.0; Z <= 16.0; Z += 4.0) { PhysicsWorld.AddCone(-4.4, Z); PhysicsWorld.AddCone(-0.4, Z); }
		PhysicsWorld.AddConcreteBarrier(-2.4, 26.0, 3.0, 1.2, 1.2, true, TEXT("wall"));
		PhysicsWorld.AddSignboard(-6.8, 22.0, TEXT("OMIN <-"), FLinearColor(0.6f, 0.1f, 0.1f), FLinearColor(0.95f, 0.26f, 0.26f));
		for (double Z = 28.0; Z <= 44.0; Z += 4.0) { PhysicsWorld.AddCone(1.1, Z); PhysicsWorld.AddCone(5.4, Z); }
		for (double Z = 58.0; Z <= 78.0; Z += 4.0) { PhysicsWorld.AddCone(-4.6, Z); PhysicsWorld.AddCone(-0.2, Z); }
		PhysicsWorld.AddConcreteBarrier(11.0, 35.0, 0.8, 1.0, 140.0, false, TEXT("guardrail"));
		PhysicsWorld.AddConcreteBarrier(-11.0, 35.0, 0.8, 1.0, 140.0, false, TEXT("guardrail"));
		AddRoadMarkings(-45.0, 115.0, 7.0);

		if (RegisteredCar) RegisteredCar->ResetCar(FVector(-2.4, 0.03, -28.0), 0.0);
		break;
	}

	case EKineticScenario::ProvingGround:
	{
		CurrentScenarioTitle = TEXT("5 · Plac Testowy — Garby, Rampa, Slup NCAP, Lod i Szuter");
		CurrentScenarioDesc = TEXT("Piaskownica soft-body: F1 Garby | F2 Rampa 75 km/h | F3 Slup NCAP 65 km/h | V: Siatka");
		CurrentActions.Add({ TEXT("Garby 36 km/h"), 36.0, TEXT("bumps") });
		CurrentActions.Add({ TEXT("Rampa 75 km/h"), 75.0, TEXT("ramp") });
		CurrentActions.Add({ TEXT("Slup NCAP 65 km/h"), 65.0, TEXT("pole") });

		for (int32 I = 0; I < 6; ++I)
		{
			const bool bL = (I % 2 == 0);
			PhysicsWorld.AddSpeedBump(bL ? 0.1 : -3.4, bL ? 3.4 : -0.1, 14.0 + I * 5.2, 0.72, 0.19);
		}
		PhysicsWorld.AddSignboard(5.2, 12.0, TEXT("GARBY 4x4"), FLinearColor(0.12f, 0.16f, 0.23f), FLinearColor(0.98f, 0.80f, 0.08f));
		PhysicsWorld.AddRamp(-16.5, -10.5, 22.0, 34.0, 1.45);
		PhysicsWorld.AddSignboard(-8.5, 22.0, TEXT("RAMPA"), FLinearColor(0.48f, 0.17f, 0.07f), FLinearColor(0.98f, 0.45f, 0.09f));
		PhysicsWorld.AddSteelPole(14.0, 36.0, 0.24, 3.6);
		PhysicsWorld.AddSignboard(17.5, 34.0, TEXT("SLUP NCAP"), FLinearColor(0.5f, 0.11f, 0.11f), FLinearColor(0.94f, 0.27f, 0.27f));
		PhysicsWorld.AddConcreteBarrier(0.0, 84.0, 14.0, 2.5, 2.4, true, TEXT("wall"));
		PhysicsWorld.AddConcreteBarrier(-14.0, 72.0, 2.2, 1.8, 2.2, true, TEXT("wall"));
		PhysicsWorld.AddSurfaceZone(22.0, 46.0, -10.0, 50.0, ESurfaceType::Ice, 0.18, TEXT("PLAC LODOWY"), FLinearColor(0.73f, 0.90f, 0.99f), 0.06f);
		PhysicsWorld.AddSurfaceZone(-42.0, -22.0, -10.0, 50.0, ESurfaceType::Gravel, 0.56, TEXT("SZUTER"), FLinearColor(0.47f, 0.44f, 0.42f), 0.92f);
		for (int32 I = 0; I < 6; ++I) PhysicsWorld.AddCone(14.0, -8.0 + I * 6.5);
		AddRoadMarkings(-40.0, 120.0, 6.0);

		if (RegisteredCar) RegisteredCar->ResetCar(FVector(0.0, 0.03, -12.0), 0.0);
		break;
	}

	case EKineticScenario::Showcase:
	{
		CurrentScenarioTitle = TEXT("6 · Showcase LookDev — Salonowy / Wrak 50 / Wrak 90");
		CurrentScenarioDesc = TEXT("F1 Salonowy | F2 Wrak 50 km/h | F3 Wrak 90 km/h | U: Zdejmij maske | L: HDRI | Mysz: Orbit");
		CurrentActions.Add({ TEXT("Salonowy"), 0.0, TEXT("pristine") });
		CurrentActions.Add({ TEXT("Wrak 50 km/h"), 50.0, TEXT("wreck50") });
		CurrentActions.Add({ TEXT("Wrak 90 km/h"), 90.0, TEXT("wreck90") });

		AddRoadMarkings(-20.0, 20.0, 6.0);
		if (RegisteredCar)
		{
			RegisteredCar->CameraMode = EKineticCameraMode::Orbit;
			RegisteredCar->ResetCar(FVector(0.0, 0.03, 0.0), 0.0);
		}
		break;
	}
	}

	RebuildScenarioVisuals();
}

void AKineticWorldActor::ReloadCurrentScenario()
{
	LoadScenario(CurrentScenario);
}

void AKineticWorldActor::TriggerScenarioAction(int32 ActionIndex)
{
	if (!RegisteredCar || !CurrentActions.IsValidIndex(ActionIndex)) return;
	const FScenarioActionDef Act = CurrentActions[ActionIndex];

	if (CurrentScenario == EKineticScenario::Showcase)
	{
		if (Act.Tag == TEXT("pristine"))
		{
			RegisteredCar->ResetCar(FVector(0.0, 0.03, 0.0), 0.0);
		}
		else if (Act.Tag == TEXT("wreck50"))
		{
			RegisteredCar->RunDeterministicCrash(50.0, 88);
		}
		else if (Act.Tag == TEXT("wreck90"))
		{
			RegisteredCar->RunDeterministicCrash(90.0, 82);
		}
		PhysicsWorld.Clear();
		ClearVisuals();
		AddRoadMarkings(-20.0, 20.0, 6.0);
		if (Act.Tag == TEXT("wreck50") || Act.Tag == TEXT("wreck90"))
		{
			SeedShowcaseCrashFX();
		}
		RegisteredCar->CameraMode = EKineticCameraMode::Orbit;
		return;
	}

	LoadScenario(CurrentScenario);

	switch (CurrentScenario)
	{
	case EKineticScenario::CrashCompare:
	{
		const double Dist = (Act.SpeedKmh <= 50.0) ? 28.0 : (Act.SpeedKmh <= 70.0 ? 38.0 : 48.0);
		RegisteredCar->ResetCar(FVector(0.0, 0.03, 65.0 - Dist), 0.0, Act.SpeedKmh, true);
		break;
	}
	case EKineticScenario::WetBraking:
	{
		const double X = (Act.Tag == TEXT("dry")) ? 3.0 : -3.0;
		RegisteredCar->ResetCar(FVector(X, 0.03, -26.0), 0.0, Act.SpeedKmh, true);
		break;
	}
	case EKineticScenario::Aquaplaning:
	{
		RegisteredCar->ResetCar(FVector(0.0, 0.03, -24.0), 0.0, Act.SpeedKmh, true);
		break;
	}
	case EKineticScenario::MooseTest:
	{
		RegisteredCar->ResetCar(FVector(-2.4, 0.03, -28.0), 0.0, Act.SpeedKmh, true);
		break;
	}
	case EKineticScenario::ProvingGround:
	{
		if (Act.Tag == TEXT("bumps"))      RegisteredCar->ResetCar(FVector(0.0, 0.03, 0.0), 0.0, 36.0, true);
		else if (Act.Tag == TEXT("ramp"))  RegisteredCar->ResetCar(FVector(-13.5, 0.03, -14.0), 0.0, 75.0, true);
		else if (Act.Tag == TEXT("pole"))  RegisteredCar->ResetCar(FVector(14.0, 0.03, 4.0), 0.0, 65.0, true);
		break;
	}
	default:
		break;
	}
}

void AKineticWorldActor::CycleBarrierMode()
{
	BarrierMode = static_cast<EKineticBarrierMode>((static_cast<uint8>(BarrierMode) + 1) % 3);
	if (CurrentScenario == EKineticScenario::CrashCompare)
	{
		LoadScenario(EKineticScenario::CrashCompare);
	}
}

void AKineticWorldActor::CycleLightingPreset()
{
	LightingPreset = static_cast<EKineticLightingPreset>((static_cast<uint8>(LightingPreset) + 1) % 4);
	ApplyLightingPreset();
}

void AKineticWorldActor::ApplyLightingPreset()
{
	UWorld* W = GetWorld();
	if (!W) return;

	for (TActorIterator<ADirectionalLight> It(W); It; ++It)
	{
		ADirectionalLight* Sun = *It;
		UDirectionalLightComponent* LC = Cast<UDirectionalLightComponent>(Sun->GetLightComponent());
		if (!LC) continue;

		switch (LightingPreset)
		{
		case EKineticLightingPreset::Day:
			Sun->SetActorRotation(FRotator(-48.f, -35.f, 0.f));
			LC->SetIntensity(8.0f);
			LC->SetLightColor(FLinearColor(1.0f, 0.96f, 0.90f));
			break;
		case EKineticLightingPreset::Sunset:
			Sun->SetActorRotation(FRotator(-12.f, -68.f, 0.f));
			LC->SetIntensity(6.5f);
			LC->SetLightColor(FLinearColor(1.0f, 0.58f, 0.28f));
			break;
		case EKineticLightingPreset::Night:
			Sun->SetActorRotation(FRotator(-55.f, 120.f, 0.f));
			LC->SetIntensity(0.45f);
			LC->SetLightColor(FLinearColor(0.35f, 0.48f, 0.85f));
			break;
		case EKineticLightingPreset::Studio:
			Sun->SetActorRotation(FRotator(-62.f, 25.f, 0.f));
			LC->SetIntensity(5.0f);
			LC->SetLightColor(FLinearColor(0.96f, 0.98f, 1.0f));
			break;
		}
		break;
	}
}

void AKineticWorldActor::RebuildScenarioVisuals()
{
	TArray<FProcMeshTangent> EmptyTan;
	int32 SecIdx = 0;

	// 1. Concrete Barriers & Guardrails
	{
		TArray<FVector> V, N; TArray<int32> T; TArray<FVector2D> UV; TArray<FLinearColor> C;
		TArray<FVector> HV, HN; TArray<int32> HT; TArray<FVector2D> HUV; TArray<FLinearColor> HC;

		for (const FWorldBox& B : PhysicsWorld.Boxes)
		{
			const FVector MinUE(B.ZMin * 100.0, -B.XMax * 100.0, B.YMin * 100.0);
			const FVector MaxUE(B.ZMax * 100.0, -B.XMin * 100.0, B.YMax * 100.0);
			if (B.bHazard)
			{
				const double SplitZ = B.YMin * 100.0 + (B.YMax - B.YMin) * 24.0;
				AppendBoxUE(HV, HT, HN, HUV, HC, MinUE, FVector(MaxUE.X, MaxUE.Y, SplitZ), FLinearColor(0.92f, 0.68f, 0.04f));
				AppendBoxUE(V, T, N, UV, C, FVector(MinUE.X, MinUE.Y, SplitZ), MaxUE, FLinearColor(0.62f, 0.65f, 0.70f));
			}
			else
			{
				AppendBoxUE(V, T, N, UV, C, MinUE, MaxUE, FLinearColor(0.54f, 0.57f, 0.61f));
			}
		}

		// Speed bumps (extruded cosine arch)
		for (const FWorldBump& Bm : PhysicsWorld.Bumps)
		{
			constexpr int32 Steps = 10;
			const float Y0 = static_cast<float>(-Bm.XMax * 100.0);
			const float Y1 = static_cast<float>(-Bm.XMin * 100.0);
			for (int32 I = 0; I < Steps; ++I)
			{
				const double T0 = -1.0 + 2.0 * static_cast<double>(I) / Steps;
				const double T1 = -1.0 + 2.0 * static_cast<double>(I + 1) / Steps;
				const double Z0 = (Bm.ZCenter + T0 * Bm.HalfLen) * 100.0;
				const double Z1 = (Bm.ZCenter + T1 * Bm.HalfLen) * 100.0;
				const double H0 = Bm.Height * FMath::Cos(FMath::Abs(T0) * UE_HALF_PI) * 100.0;
				const double H1 = Bm.Height * FMath::Cos(FMath::Abs(T1) * UE_HALF_PI) * 100.0;
				AppendQuadUE(HV, HT, HN, HUV, HC,
					FVector(Z0, Y0, H0), FVector(Z1, Y0, H1), FVector(Z1, Y1, H1), FVector(Z0, Y1, H0),
					FVector::UpVector, FLinearColor(0.95f, 0.72f, 0.08f));
			}
		}

		// Launch ramps
		for (const FWorldRamp& R : PhysicsWorld.Ramps)
		{
			const float X0 = static_cast<float>(R.ZStart * 100.0);
			const float X1 = static_cast<float>(R.ZEnd * 100.0);
			const float Y0 = static_cast<float>(-R.XMax * 100.0);
			const float Y1 = static_cast<float>(-R.XMin * 100.0);
			const float H = static_cast<float>(R.Height * 100.0);
			const FVector SlopeN = FVector(-R.Height, 0.0, R.ZEnd - R.ZStart).GetSafeNormal();
			AppendQuadUE(HV, HT, HN, HUV, HC,
				FVector(X0, Y0, 0.f), FVector(X1, Y0, H), FVector(X1, Y1, H), FVector(X0, Y1, 0.f),
				SlopeN, FLinearColor(0.88f, 0.44f, 0.08f));
			AppendQuadUE(V, T, N, UV, C,
				FVector(X1, Y0, 0.f), FVector(X1, Y1, 0.f), FVector(X1, Y1, H), FVector(X1, Y0, H),
				FVector::ForwardVector, FLinearColor(0.45f, 0.48f, 0.52f));
		}

		if (V.Num() > 0)
		{
			ScenarioStaticMesh->CreateMeshSection_LinearColor(SecIdx, V, T, N, UV, C, EmptyTan, false);
			if (ConcreteMID) ScenarioStaticMesh->SetMaterial(SecIdx, ConcreteMID);
			++SecIdx;
		}
		if (HV.Num() > 0)
		{
			ScenarioStaticMesh->CreateMeshSection_LinearColor(SecIdx, HV, HT, HN, HUV, HC, EmptyTan, false);
			if (HazardMID) ScenarioStaticMesh->SetMaterial(SecIdx, HazardMID);
			++SecIdx;
		}
	}

	// 2. Rigid Euro NCAP Steel Poles
	if (PhysicsWorld.Cylinders.Num() > 0)
	{
		TArray<FVector> V, N; TArray<int32> T; TArray<FVector2D> UV; TArray<FLinearColor> C;
		for (const FWorldCylinder& Cyl : PhysicsWorld.Cylinders)
		{
			const FVector BaseUE = SimToUE(Cyl.X, 0.0, Cyl.Z);
			const float R = static_cast<float>(Cyl.Radius * 100.0);
			const float H = static_cast<float>(Cyl.YMax * 100.0);
			constexpr int32 Segs = 20;
			const int32 BaseIdx = V.Num();
			for (int32 I = 0; I <= Segs; ++I)
			{
				const float Ang = (static_cast<float>(I) / Segs) * UE_TWO_PI;
				const float Cx = FMath::Cos(Ang), Sy = FMath::Sin(Ang);
				const FVector Norm(Cx, Sy, 0.f);
				V.Add(BaseUE + FVector(Cx * R, Sy * R, 0.f)); N.Add(Norm); UV.Add(FVector2D(static_cast<float>(I) / Segs, 0.f)); C.Add(FLinearColor(0.92f, 0.72f, 0.06f));
				V.Add(BaseUE + FVector(Cx * R, Sy * R, H));   N.Add(Norm); UV.Add(FVector2D(static_cast<float>(I) / Segs, 1.f)); C.Add(FLinearColor(0.76f, 0.80f, 0.85f));
			}
			for (int32 I = 0; I < Segs; ++I)
			{
				const int32 A = BaseIdx + I * 2;
				T.Add(A); T.Add(A + 1); T.Add(A + 2);
				T.Add(A + 2); T.Add(A + 1); T.Add(A + 3);
			}
		}
		ScenarioStaticMesh->CreateMeshSection_LinearColor(SecIdx, V, T, N, UV, C, EmptyTan, false);
		if (SteelPoleMID) ScenarioStaticMesh->SetMaterial(SecIdx, SteelPoleMID);
		++SecIdx;
	}

	// 3. Surface Zones (Wet, Water, Ice, Gravel)
	for (int32 Zi = 0; Zi < PhysicsWorld.SurfaceZones.Num(); ++Zi)
	{
		const FWorldSurfaceZone& Z = PhysicsWorld.SurfaceZones[Zi];
		TArray<FVector> V, N; TArray<int32> T; TArray<FVector2D> UV; TArray<FLinearColor> C;
		const float ZHeight = 0.8f + Zi * 0.25f;
		const FVector P0(Z.ZMin * 100.0, -Z.XMax * 100.0, ZHeight);
		const FVector P1(Z.ZMax * 100.0, -Z.XMax * 100.0, ZHeight);
		const FVector P2(Z.ZMax * 100.0, -Z.XMin * 100.0, ZHeight);
		const FVector P3(Z.ZMin * 100.0, -Z.XMin * 100.0, ZHeight);
		AppendQuadUE(V, T, N, UV, C, P0, P1, P2, P3, FVector::UpVector, Z.Tint, 6.f, 12.f);
		SurfaceZoneMesh->CreateMeshSection_LinearColor(Zi, V, T, N, UV, C, EmptyTan, false);

		UMaterialInterface* Mat = WetMID;
		if (Z.Info.Type == ESurfaceType::Water) Mat = WaterMID;
		else if (Z.Info.Type == ESurfaceType::Ice) Mat = IceMID;
		else if (Z.Info.Type == ESurfaceType::Gravel) Mat = GravelMID;
		if (Mat) SurfaceZoneMesh->SetMaterial(Zi, Mat);
	}

	// 4. Dynamic Traffic Cones
	for (int32 Ci = 0; Ci < PhysicsWorld.Cones.Num(); ++Ci)
	{
		const FWorldCone& Cn = PhysicsWorld.Cones[Ci];
		UProceduralMeshComponent* CM = NewObject<UProceduralMeshComponent>(this);
		CM->RegisterComponent();
		CM->AttachToComponent(RootScene, FAttachmentTransformRules::KeepRelativeTransform);
		CM->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		CM->SetCastShadow(true);

		TArray<FVector> V, N; TArray<int32> T; TArray<FVector2D> UV; TArray<FLinearColor> C;
		// Pyramid traffic cone (base 34cm, height 68cm)
		AppendBoxUE(V, T, N, UV, C, FVector(-18, -18, 0), FVector(18, 18, 6), FLinearColor(0.12f, 0.14f, 0.18f));
		AppendBoxUE(V, T, N, UV, C, FVector(-12, -12, 6), FVector(12, 12, 34), FLinearColor(0.98f, 0.42f, 0.05f));
		AppendBoxUE(V, T, N, UV, C, FVector(-8, -8, 34), FVector(8, 8, 52), FLinearColor(0.96f, 0.97f, 0.98f));
		AppendBoxUE(V, T, N, UV, C, FVector(-5, -5, 52), FVector(5, 5, 70), FLinearColor(0.98f, 0.42f, 0.05f));
		CM->CreateMeshSection_LinearColor(0, V, T, N, UV, C, EmptyTan, false);
		if (ConeMID) CM->SetMaterial(0, ConeMID);
		CM->SetWorldLocation(SimToUE(Cn.X, Cn.Y, Cn.Z));
		ConeMeshes.Add(CM);
	}

	// 5. 3D World Signboards
	for (const FWorldSignboard& S : PhysicsWorld.Signboards)
	{
		UTextRenderComponent* TR = NewObject<UTextRenderComponent>(this);
		TR->RegisterComponent();
		TR->AttachToComponent(RootScene, FAttachmentTransformRules::KeepRelativeTransform);
		TR->SetText(FText::FromString(S.Text));
		TR->SetWorldSize(32.f);
		TR->SetHorizontalAlignment(EHTA_Center);
		TR->SetTextRenderColor(S.AccentColor.ToFColor(true));
		TR->SetWorldLocation(SimToUE(S.X, 1.85, S.Z));
		TR->SetWorldRotation(FRotator(0.f, 180.f, 0.f)); // Face approaching car (-X)
		SignTexts.Add(TR);
	}

	// 6. Honeycomb barrier face (if active)
	if (PhysicsWorld.bHasHoneycomb)
	{
		RebuildHoneycombVisual();
	}
}

void AKineticWorldActor::RebuildHoneycombVisual()
{
	if (!PhysicsWorld.bHasHoneycomb) return;
	const FKineticHoneycomb& HC = PhysicsWorld.Honeycomb;
	LastHoneycombRevision = HC.Revision;

	// Exact port of ncap/src/world/BarrierFace.js: continuous deforming 2-zone aluminum cladding!
	if (!bHoneycombMeshBuilt)
	{
		bHoneycombMeshBuilt = true;
		HoneycombRestLocal.Reset();
		HoneycombTrisUE.Reset();
		HoneycombUVs.Reset();

		auto AppendSubdivBox = [&](double BottomY, double HeightY, double DepthZ, int32 SegX, int32 SegY, int32 SegZ)
		{
			auto EmitFace = [&](const FVector3d& Orig, const FVector3d& UAxis, const FVector3d& VAxis, int32 Nu, int32 Nv, bool bFlip)
			{
				const int32 Base = HoneycombRestLocal.Num();
				for (int32 J = 0; J <= Nv; ++J)
				{
					const double V = static_cast<double>(J) / Nv;
					for (int32 I = 0; I <= Nu; ++I)
					{
						const double U = static_cast<double>(I) / Nu;
						HoneycombRestLocal.Add(Orig + UAxis * U + VAxis * V);
						HoneycombUVs.Add(FVector2D(U, V));
					}
				}
				const int32 Stride = Nu + 1;
				for (int32 J = 0; J < Nv; ++J)
				{
					for (int32 I = 0; I < Nu; ++I)
					{
						const int32 A = Base + J * Stride + I;
						const int32 B = A + 1;
						const int32 C = A + Stride;
						const int32 D = C + 1;
						if (!bFlip)
						{
							HoneycombTrisUE.Add(A); HoneycombTrisUE.Add(B); HoneycombTrisUE.Add(C);
							HoneycombTrisUE.Add(B); HoneycombTrisUE.Add(D); HoneycombTrisUE.Add(C);
						}
						else
						{
							HoneycombTrisUE.Add(A); HoneycombTrisUE.Add(C); HoneycombTrisUE.Add(B);
							HoneycombTrisUE.Add(B); HoneycombTrisUE.Add(C); HoneycombTrisUE.Add(D);
						}
					}
				}
			};
			// Local coords: u in [0..1], v in [BottomY..BottomY+HeightY], z in [-DepthZ..0]
			// Verified outward UE CW normals on all 6 faces (fixes Top/Bottom bFlip!)
			EmitFace(FVector3d(0, BottomY + HeightY, -DepthZ), FVector3d(1, 0, 0), FVector3d(0, 0, DepthZ), SegX, SegZ, true); // Top
			EmitFace(FVector3d(0, BottomY, 0), FVector3d(1, 0, 0), FVector3d(0, 0, -DepthZ), SegX, SegZ, true);                // Bottom
			EmitFace(FVector3d(0, BottomY, -DepthZ), FVector3d(1, 0, 0), FVector3d(0, HeightY, 0), SegX, SegY, true);          // Front (-Z facing car!)
			EmitFace(FVector3d(1, BottomY, 0), FVector3d(-1, 0, 0), FVector3d(0, HeightY, 0), SegX, SegY, true);               // Back
			EmitFace(FVector3d(1, BottomY, -DepthZ), FVector3d(0, 0, DepthZ), FVector3d(0, HeightY, 0), SegZ, SegY, true);     // Left (+X)
			EmitFace(FVector3d(0, BottomY, 0), FVector3d(0, 0, -DepthZ), FVector3d(0, HeightY, 0), SegZ, SegY, true);          // Right (0)
		};

		// Exact BarrierFace.js 4x resolution (56 x 20 x 32) so cos(32*pi*w) foil corrugations never alias!
		const FHoneycombCell& LowerRef = HC.Cells[0];
		AppendSubdivBox(0.0, LowerRef.Dy * 5.0, LowerRef.Depth, HC.Cols * 4, 20, 32);
		HoneycombLowerBoundary = HoneycombRestLocal.Num();

		const FHoneycombCell& UpperRef = HC.Cells[5 * HC.Cols];
		AppendSubdivBox(0.33, UpperRef.Dy * 5.0, UpperRef.Depth, HC.Cols * 4, 20, 32);

		const int32 VCount = HoneycombRestLocal.Num();
		HoneycombPosUE.SetNumZeroed(VCount);
		HoneycombNormUE.Init(FVector::UpVector, VCount);
		HoneycombColors.Init(FLinearColor::White, VCount);

		TArray<FProcMeshTangent> EmptyTan;
		HoneycombMesh->CreateMeshSection_LinearColor(
			0, HoneycombPosUE, HoneycombTrisUE, HoneycombNormUE, HoneycombUVs, HoneycombColors, EmptyTan, false);
		if (HoneycombMID) HoneycombMesh->SetMaterial(0, HoneycombMID);
	}

	// Deform every vertex with bilinear cell stroke interpolation + 0.012*crush foil buckling + foil ripple shading
	const int32 VCount = HoneycombRestLocal.Num();
	for (int32 I = 0; I < VCount; ++I)
	{
		const bool bLower = (I < HoneycombLowerBoundary);
		const int32 Row = bLower ? 0 : 5;
		const FHoneycombCell& RefCell = HC.Cells[Row * HC.Cols];
		const double Dy = RefCell.Dy;
		const double Depth = RefCell.Depth;

		const double U = HoneycombRestLocal[I].X;
		const double V = HoneycombRestLocal[I].Y;
		const double W = -HoneycombRestLocal[I].Z / Depth;

		const double Gx = FMath::Clamp(U * HC.Cols - 0.5, 0.0, static_cast<double>(HC.Cols - 1));
		const double Gy = FMath::Clamp((V - (bLower ? 0.0 : 0.33)) / Dy - 0.5, 0.0, 4.0);
		const int32 J = FMath::Min(HC.Cols - 2, FMath::FloorToInt(Gx));
		const int32 K = FMath::Min(3, FMath::FloorToInt(Gy));
		const double Fx = Gx - J;
		const double Fy = Gy - K;
		const int32 A = (Row + K) * HC.Cols + J;
		const int32 B = A + HC.Cols;

		const double Stroke = (1.0 - Fy) * ((1.0 - Fx) * HC.Cells[A].Stroke + Fx * HC.Cells[A + 1].Stroke)
			+ Fy * ((1.0 - Fx) * HC.Cells[B].Stroke + Fx * HC.Cells[B + 1].Stroke);
		const double Crush = Stroke / Depth;
		const double Buckle = 0.012 * Crush * W * FMath::Sin(55.0 * U + 33.0 * V) * FMath::Sin(86.0 * V + 23.0 * W);

		const double SimX = HC.Left + U + Buckle;
		const double SimY = HC.Bottom + V + Buckle * 0.6;
		const double SimZ = HC.BackingZ - W * (Depth - Stroke) + Buckle;
		HoneycombPosUE[I] = SimToUE(SimX, SimY, SimZ);

		const bool bFront = (W > 0.999);
		const bool bSlot = bLower && bFront && FMath::Min(FMath::Abs(V - 0.11), FMath::Abs(V - 0.22)) < 0.006;
		// sRGB -> linear colors matching BarrierFace.js (0x383c43 slot, 0xe59a33 orange bumper, 0x90bcd5 blue core, 0xadbac3 aluminum foil)
		FLinearColor Col = bSlot ? FLinearColor(0.04f, 0.045f, 0.056f, 1.f)
			: (bFront ? (bLower ? FLinearColor(0.79f, 0.32f, 0.03f, 1.f) : FLinearColor(0.28f, 0.50f, 0.67f, 1.f))
			: FLinearColor(0.42f, 0.49f, 0.55f, 1.f));
		const float Foil = bFront ? 1.0f : static_cast<float>(0.79 + 0.16 * FMath::Cos(32.0 * UE_DOUBLE_PI * W));
		const float Darken = Foil * static_cast<float>(1.0 - 0.62 * Crush);
		HoneycombColors[I] = FLinearColor(Col.R * Darken, Col.G * Darken, Col.B * Darken, 1.f);
	}

	// Recompute smooth vertex normals so rolled creases & crushed pockets catch Lumen directional lighting
	HoneycombNormUE.SetNumZeroed(VCount);
	for (int32 T = 0; T + 2 < HoneycombTrisUE.Num(); T += 3)
	{
		const int32 A = HoneycombTrisUE[T], B = HoneycombTrisUE[T + 1], C = HoneycombTrisUE[T + 2];
		const FVector Fn = FVector::CrossProduct(HoneycombPosUE[C] - HoneycombPosUE[A], HoneycombPosUE[B] - HoneycombPosUE[A]);
		HoneycombNormUE[A] += Fn; HoneycombNormUE[B] += Fn; HoneycombNormUE[C] += Fn;
	}
	for (int32 I = 0; I < VCount; ++I) HoneycombNormUE[I] = HoneycombNormUE[I].GetSafeNormal();

	TArray<FProcMeshTangent> EmptyTan;
	HoneycombMesh->UpdateMeshSection_LinearColor(0, HoneycombPosUE, HoneycombNormUE, HoneycombUVs, HoneycombColors, EmptyTan);
}

void AKineticWorldActor::UpdateConesVisual()
{
	const int32 N = FMath::Min(ConeMeshes.Num(), PhysicsWorld.Cones.Num());
	for (int32 I = 0; I < N; ++I)
	{
		const FWorldCone& Cn = PhysicsWorld.Cones[I];
		if (!Cn.bKnocked) continue;
		ConeMeshes[I]->SetWorldLocationAndRotation(
			SimToUE(Cn.X, Cn.Y, Cn.Z),
			FRotator(FMath::RadiansToDegrees(Cn.Rx), 0.f, FMath::RadiansToDegrees(Cn.Rz)));
	}
}

void AKineticWorldActor::SpawnImpactVFX(const FImpactEvent& Ev)
{
	if (!VFXComp) return;
	const FVector3d SimPos(Ev.X, Ev.Y, Ev.Z);
	const double BaseVx = RegisteredCar ? RegisteredCar->SoftCar.Basis.Vel.X : 0.0;
	const double BaseVz = RegisteredCar ? RegisteredCar->SoftCar.Basis.Vel.Z : 0.0;

	if (Ev.Kind == TEXT("temperedGlass") || Ev.Kind == TEXT("glass"))
	{
		VFXComp->EmitDebrisBurst(SimPos, FMath::Max(0.85, Ev.Intensity), Ev.Kind, BaseVx, BaseVz);
	}
	else if (Ev.Kind == TEXT("scrape"))
	{
		VFXComp->EmitSparkBurst(SimPos, Ev.Intensity, FMath::CeilToInt(4.0 + Ev.Intensity * 7.0), BaseVx, BaseVz, true);
	}
	else
	{
		VFXComp->EmitSparkBurst(SimPos, Ev.Intensity, FMath::CeilToInt(10.0 + Ev.Intensity * 22.0), BaseVx, BaseVz, false);
		VFXComp->EmitDebrisBurst(SimPos, Ev.Intensity, TEXT("crash"), BaseVx, BaseVz);
		if (Ev.Intensity > 0.35)
		{
			for (int32 D = 0; D < 3; ++D)
			{
				VFXComp->EmitCloud(
					FVector3d(Ev.X + FMath::FRandRange(-0.4f, 0.4f), Ev.Y + FMath::FRandRange(0.f, 0.4f), Ev.Z + FMath::FRandRange(-0.3f, 0.3f)),
					FVector3d(FMath::FRandRange(-1.5f, 1.5f), 0.8 + FMath::FRandRange(0.f, 1.4f), FMath::FRandRange(-1.5f, 1.5f)),
					FMath::FRandRange(1.4f, 2.2f), 0.45, 2.1,
					FLinearColor(0.76f, 0.74f, 0.70f, 1.f), 0.34, 0.30, 2.0);
			}
		}
	}
}

void AKineticWorldActor::EmitWheelVFX(int32 WheelIdx, const FSoftWheel& W)
{
	if (VFXComp && RegisteredCar)
	{
		VFXComp->EmitWheelFX(WheelIdx, W, RegisteredCar->SoftCar, PhysicsWorld);
	}
}

void AKineticWorldActor::SeedShowcaseCrashFX()
{
	if (VFXComp && RegisteredCar)
	{
		VFXComp->SeedShowcaseCrashFX(RegisteredCar->SoftCar, PhysicsWorld);
	}
}

void AKineticWorldActor::ClearVFX()
{
	if (VFXComp) VFXComp->ClearAll();
}

void AKineticWorldActor::UpdateAndDrawVFX(float DeltaSeconds)
{
	if (!VFXComp || !RegisteredCar) return;

	FVector CamPos = FVector::ZeroVector;
	FVector CamRight = FVector::RightVector;
	FVector CamUp = FVector::UpVector;
	if (RegisteredCar->CameraComp)
	{
		CamPos = RegisteredCar->CameraComp->GetComponentLocation();
		CamRight = RegisteredCar->CameraComp->GetRightVector();
		CamUp = RegisteredCar->CameraComp->GetUpVector();
	}
	VFXComp->UpdateVFX(DeltaSeconds, RegisteredCar->SoftCar, PhysicsWorld, CamPos, CamRight, CamUp);
}

void AKineticWorldActor::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);

	if (PhysicsWorld.bHasHoneycomb && PhysicsWorld.Honeycomb.Revision != LastHoneycombRevision)
	{
		RebuildHoneycombVisual();
	}
	UpdateConesVisual();
	UpdateAndDrawVFX(DeltaSeconds);
}

FString AKineticWorldActor::GetScenarioName(EKineticScenario Scenario) const
{
	switch (Scenario)
	{
	case EKineticScenario::CrashCompare:  return TEXT("1: Zderzenia");
	case EKineticScenario::WetBraking:    return TEXT("2: Hamowanie & ABS");
	case EKineticScenario::Aquaplaning:   return TEXT("3: Aquaplaning");
	case EKineticScenario::MooseTest:     return TEXT("4: Test Losia & ESP");
	case EKineticScenario::ProvingGround: return TEXT("5: Plac Testowy");
	case EKineticScenario::Showcase:      return TEXT("6: Showcase LookDev");
	default: return TEXT("Scenario");
	}
}

FString AKineticWorldActor::GetBarrierModeName() const
{
	switch (BarrierMode)
	{
	case EKineticBarrierMode::Rigid100:      return TEXT("100% Sztywna");
	case EKineticBarrierMode::OffsetRigid40: return TEXT("40% Offset Sztywna");
	case EKineticBarrierMode::Honeycomb40:   return TEXT("40% Honeycomb UN R94");
	default: return TEXT("Sztywna");
	}
}

FString AKineticWorldActor::GetLightingPresetName() const
{
	switch (LightingPreset)
	{
	case EKineticLightingPreset::Day:    return TEXT("Sloneczny dzien");
	case EKineticLightingPreset::Sunset: return TEXT("Zlota godzina");
	case EKineticLightingPreset::Night:  return TEXT("Noc (plener)");
	case EKineticLightingPreset::Studio: return TEXT("Studio LookDev");
	default: return TEXT("Dzien");
	}
}
