#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Pawn.h"
#include "Physics/KineticSoftBodyCar.h"
#include "Vehicle/KineticMeshGeometry.h"
#include "Vehicle/KineticCrushDeformer.h"
#include "Vehicle/KineticMechanicalVisuals.h"
#include "KineticCarActor.generated.h"

class UProceduralMeshComponent;
class USpotLightComponent;
class UCameraComponent;
class USpringArmComponent;
class UMaterialInterface;
class UMaterialInstanceDynamic;
class UStaticMesh;
class AKineticWorldActor;
class UKineticAudioComponent;

UENUM(BlueprintType)
enum class EKineticCameraMode : uint8
{
	Chase = 0,
	Hood,
	SideCrash,
	Orbit
};

UENUM(BlueprintType)
enum class EKineticMeshViewMode : uint8
{
	Normal = 0,
	XRay,
	SkeletonOnly
};

UCLASS()
class KINETICIMPACT_API AKineticCarActor : public APawn
{
	GENERATED_BODY()

public:
	AKineticCarActor();

	virtual void BeginPlay() override;
	virtual void Tick(float DeltaSeconds) override;

	/** Core 960 Hz Node-Beam Soft-Body Physics instance */
	KineticSim::FKineticSoftBodyCar SoftCar;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Kinetic|Components")
	TObjectPtr<USceneComponent> RootScene;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Kinetic|Components")
	TObjectPtr<UProceduralMeshComponent> BodyMesh;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Kinetic|Components")
	TObjectPtr<UProceduralMeshComponent> EngineBayMesh;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Kinetic|Components")
	TObjectPtr<UProceduralMeshComponent> CoolingPackMesh;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Kinetic|Components")
	TObjectPtr<UProceduralMeshComponent> SuspensionMesh;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Kinetic|Components")
	TObjectPtr<UProceduralMeshComponent> AirbagMesh;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Kinetic|Components")
	TObjectPtr<UProceduralMeshComponent> ContactShadowMesh;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Kinetic|Components")
	TObjectPtr<USpringArmComponent> CameraBoom;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Kinetic|Components")
	TObjectPtr<UCameraComponent> CameraComp;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Kinetic|Components")
	TObjectPtr<USpotLightComponent> HeadlightLeft;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Kinetic|Components")
	TObjectPtr<USpotLightComponent> HeadlightRight;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Kinetic|Components")
	TObjectPtr<UKineticAudioComponent> SoundComp;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Kinetic|Wheels")
	TArray<TObjectPtr<UProceduralMeshComponent>> WheelMeshes;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Kinetic|Wheels")
	TArray<TObjectPtr<UProceduralMeshComponent>> CaliperMeshes;

	/** Imported BMW M3 StaticMesh assets to classify, subdivide, bind & deform with Stage 7 crush pipeline. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Kinetic|Visuals")
	TArray<TObjectPtr<UStaticMesh>> ImportedCarMeshes;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Kinetic|Visuals")
	TObjectPtr<UMaterialInterface> PaintMaterialOverride;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Kinetic|Visuals")
	TObjectPtr<UMaterialInterface> GlassMaterialOverride;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Kinetic|Visuals")
	TObjectPtr<UMaterialInterface> DarkTrimMaterialOverride;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Kinetic|State")
	EKineticCameraMode CameraMode = EKineticCameraMode::Chase;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Kinetic|State")
	EKineticMeshViewMode MeshViewMode = EKineticMeshViewMode::Normal;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Kinetic|State")
	float SimTimeScale = 1.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Kinetic|State")
	bool bHoodRemoved = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Kinetic|State")
	bool bShowHUD = true;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Kinetic|State")
	bool bAudioMuted = false;

	UPROPERTY(Transient)
	TObjectPtr<AKineticWorldActor> WorldManager;

	/** Rebuild deformable Stage 7 body, shell, cooling pack, and wheels from ImportedCarMeshes. */
	UFUNCTION(BlueprintCallable, Category = "Kinetic")
	void RebuildCarVisuals();

	/** Reset physics & visuals for a fresh run. */
	void ResetCar(const FVector& SimPos, double SpawnYaw = 0.0, double InitialSpeedKmh = 0.0, bool bEnableCruise = false);

	/** Run deterministic synchronous 960 Hz crash frames (used by Showcase wreck presets & tests). */
	void RunDeterministicCrash(double SpeedKmh, int32 PhysicsFrames60Hz);

	void CycleCameraMode();
	void CycleMeshViewMode();
	void CycleTimeScale();
	void ToggleHoodRemoved();
	void ToggleAudioMute();
	void SetOrbitCameraView(float YawDeg, float PitchDeg, float DistanceCm);

private:
	// Stage 7 Soft-Body Crush Geometry & Deformation State
	TArray<KineticDeform::FSkinnedBodyEntry> SkinnedEntries;
	TArray<int32> CageNodeIndices;
	FVector3d RefOriginSim = FVector3d::ZeroVector;
	TArray<FVector3d> CageDispSim;
	TArray<double> CageDmg;
	TArray<double> CageScrape;
	int32 NextBodySectionIdx = 0;

	KineticDeform::FEngineOBB EngineOBB;
	KineticMech::FCoolingPackVisual CoolingPack;
	KineticMech::FWheelVisualState WheelStates[4];
	KineticMech::FHeadlampState HeadlampStates[2];
	int32 LampCoverEntryIdx = -1;
	float WindshieldFractureBlend = 0.0f;
	float RearGlassFractureBlend = 0.0f;
	float DetachedWheelRoll[4] = { 0.f, 0.f, 0.f, 0.f };
	float DetachedWheelSpin[4] = { 0.f, 0.f, 0.f, 0.f };

	// Camera smoothing & orbit state
	FVector SmoothedCamFocusUE = FVector::ZeroVector;
	FVector SmoothedCamFwdUE = FVector::ForwardVector;
	float OrbitYawDeg = 38.f;
	float OrbitPitchDeg = -16.f;
	float OrbitDistanceCm = 520.f;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> PaintMID;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> GlassMID;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> RearGlassMID;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> SideGlassMID;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> TrimMID;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> CarbonFiberMID;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> TireMID;

	UPROPERTY(Transient)
	TArray<TObjectPtr<UMaterialInstanceDynamic>> RotorMIDs;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> EngineMID;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> AirbagMID;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> InnerPrimerMID;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> CutMetalMID;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> PolymerMID;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> CaliperMID;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> RadiatorMID;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> ExhaustMID;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> BrakeLightMID;

	void InitMaterials();
	void InitCageNodesAndReference();
	void TryAutoDiscoverImportedCarMeshes();
	int32 RegisterSkinnedEntry(
		const KineticGeo::FTriBucket& RawBucket,
		UMaterialInterface* Mat,
		const FString& EntryName,
		KineticSim::EPartId PartId,
		bool bIsGlass,
		bool bIsPaint,
		double SubdivEdgeLen,
		int32 SubdivPasses);
	bool BuildFromImportedMeshes();
	void BuildProceduralE92Fallback();
	void BuildUndercarriageDetails();
	void BuildWheelMeshes();
	void BuildEngineBayMesh();
	void BuildAirbagMesh();
	void BuildContactShadowMesh();

	void HandlePlayerInput(float DeltaSeconds);
	void UpdateMechanicalVisuals();
	void UpdateSuspensionVisuals();
	void UpdateDeformableBody(float DeltaSeconds);
	void UpdateWheelsAndMechanics(float DeltaSeconds);
	void UpdateAirbagsAndLights();
	void UpdateCamera(float DeltaSeconds);
	void DrawSoftBodyDebugSkeleton();
};
