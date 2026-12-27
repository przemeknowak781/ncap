#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "Physics/KineticPhysicsWorld.h"
#include "KineticWorldActor.generated.h"

class UProceduralMeshComponent;
class UTextRenderComponent;
class UMaterialInterface;
class UMaterialInstanceDynamic;
class UDirectionalLightComponent;
class AKineticCarActor;
class UKineticVFXComponent;

UENUM(BlueprintType)
enum class EKineticScenario : uint8
{
	CrashCompare = 0,
	WetBraking,
	Aquaplaning,
	MooseTest,
	ProvingGround,
	Showcase
};

UENUM(BlueprintType)
enum class EKineticBarrierMode : uint8
{
	Rigid100 = 0,
	OffsetRigid40,
	Honeycomb40
};

UENUM(BlueprintType)
enum class EKineticLightingPreset : uint8
{
	Day = 0,
	Sunset,
	Night,
	Studio
};

struct FScenarioActionDef
{
	FString Label;
	double SpeedKmh = 56.0;
	FName Tag = NAME_None;
};

struct FKineticVfxParticle
{
	FVector PosUE = FVector::ZeroVector;
	FVector VelUE = FVector::ZeroVector;
	float Life = 0.f;
	float MaxLife = 1.f;
	FColor Color = FColor::Orange;
	float Size = 8.f;
	bool bIsStreak = true;
};

UCLASS()
class KINETICIMPACT_API AKineticWorldActor : public AActor
{
	GENERATED_BODY()

public:
	AKineticWorldActor();

	virtual void BeginPlay() override;
	virtual void Tick(float DeltaSeconds) override;

	KineticSim::FKineticPhysicsWorld PhysicsWorld;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Kinetic|World")
	TObjectPtr<USceneComponent> RootScene;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Kinetic|World")
	TObjectPtr<UProceduralMeshComponent> GroundMesh;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Kinetic|World")
	TObjectPtr<UProceduralMeshComponent> ScenarioStaticMesh;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Kinetic|World")
	TObjectPtr<UProceduralMeshComponent> HoneycombMesh;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Kinetic|World")
	TObjectPtr<UProceduralMeshComponent> SurfaceZoneMesh;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Kinetic|World")
	TObjectPtr<UProceduralMeshComponent> RoadMarkingMesh;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Kinetic|World")
	TObjectPtr<UProceduralMeshComponent> TreelineMesh;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Kinetic|VFX")
	TObjectPtr<UKineticVFXComponent> VFXComp;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Kinetic|World")
	EKineticScenario CurrentScenario = EKineticScenario::CrashCompare;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Kinetic|World")
	EKineticBarrierMode BarrierMode = EKineticBarrierMode::Rigid100;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Kinetic|World")
	EKineticLightingPreset LightingPreset = EKineticLightingPreset::Day;

	UPROPERTY(Transient)
	TObjectPtr<AKineticCarActor> RegisteredCar;

	FString CurrentScenarioTitle;
	FString CurrentScenarioDesc;
	TArray<FScenarioActionDef> CurrentActions;

	UFUNCTION(BlueprintCallable, Category = "Kinetic")
	void LoadScenario(EKineticScenario Scenario);

	UFUNCTION(BlueprintCallable, Category = "Kinetic")
	void ReloadCurrentScenario();

	UFUNCTION(BlueprintCallable, Category = "Kinetic")
	void TriggerScenarioAction(int32 ActionIndex);

	UFUNCTION(BlueprintCallable, Category = "Kinetic")
	void CycleBarrierMode();

	UFUNCTION(BlueprintCallable, Category = "Kinetic")
	void CycleLightingPreset();

	void BuildCrashCorridorForShowcase();
	void SpawnImpactVFX(const KineticSim::FImpactEvent& Ev);
	void EmitWheelVFX(int32 WheelIdx, const KineticSim::FSoftWheel& W);
	void SeedShowcaseCrashFX();
	void ClearVFX();

	FString GetScenarioName(EKineticScenario Scenario) const;
	FString GetBarrierModeName() const;
	FString GetLightingPresetName() const;

private:
	int32 LastHoneycombRevision = -1;
	// Continuous deforming BarrierFace.js cladding buffers
	bool bHoneycombMeshBuilt = false;
	int32 HoneycombLowerBoundary = 0;
	TArray<FVector3d> HoneycombRestLocal; // (u in [0..1], v in [0..0.65], z in [-depth..0])
	TArray<int32> HoneycombTrisUE;
	TArray<FVector> HoneycombPosUE;
	TArray<FVector> HoneycombNormUE;
	TArray<FVector2D> HoneycombUVs;
	TArray<FLinearColor> HoneycombColors;

	UPROPERTY(Transient)
	TArray<TObjectPtr<UProceduralMeshComponent>> ConeMeshes;

	UPROPERTY(Transient)
	TArray<TObjectPtr<UTextRenderComponent>> SignTexts;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> AsphaltMID;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> ConcreteMID;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> HoneycombMID;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> HazardMID;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> SteelPoleMID;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> WetMID;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> WaterMID;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> IceMID;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> GravelMID;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> MarkingMID;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> ConeMID;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> FoliageMID;

	void InitMaterials();
	void BuildBaseGround();
	void BuildPerimeterTreeline();
	void ClearVisuals();
	void RebuildScenarioVisuals();
	void RebuildHoneycombVisual();
	void UpdateConesVisual();
	void UpdateAndDrawVFX(float DeltaSeconds);
	void ApplyLightingPreset();

	void AddRoadMarkings(double ZStart, double ZEnd, double HalfWidth);
};
