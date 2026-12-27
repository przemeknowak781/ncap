#pragma once

#include "CoreMinimal.h"
#include "Components/SceneComponent.h"
#include "Physics/KineticPhysicsTypes.h"
#include "KineticVFXComponent.generated.h"

class UProceduralMeshComponent;
class UMaterialInterface;

namespace KineticSim
{
	class FKineticSoftBodyCar;
	class FKineticPhysicsWorld;
}

/**
 * KINETIC IMPACT — VFX 2.0 Automotive Effects Engine (1:1 port of ncap/src/fx/VFXManager.js)
 * 1. Camera-aligned velocity-stretched HDR spark ribbons with asphalt bounce splitting
 * 2. Sun-lit FBM volumetric smoke & steam billboards (radiator steam, V8 oil smoke, tire smoke, dust, mist)
 * 3. Water splash droplet arcs for wet asphalt & aquaplaning
 * 4. Dual-pool 3D tumbling crash debris (Fire Orange/ABS/aluminum splinters + specular glass crystals)
 * 5. Spreading glossy glycol coolant / oil puddle beneath ruptured radiator
 * 6. Persistent tire skidmarks on asphalt
 */
UCLASS(ClassGroup = (KineticImpact), meta = (BlueprintSpawnableComponent))
class KINETICIMPACT_API UKineticVFXComponent : public USceneComponent
{
	GENERATED_BODY()

public:
	UKineticVFXComponent();

	void InitializeVFX(AActor* OwnerActor);
	void ClearAll();

	void EmitSparkBurst(const FVector3d& SimPos, double Intensity, int32 Count, double BaseVx, double BaseVz, bool bIsScrape);
	void EmitCloud(
		const FVector3d& SimPos,
		const FVector3d& SimVel,
		double Life,
		double SizeStart,
		double SizeEnd,
		const FLinearColor& Color,
		double MaxOpacity,
		double Buoyancy,
		double Drag);
	void EmitWaterSplash(const FVector3d& SimPos, double Vx, double Vy, double Vz, int32 Count);
	void EmitDebrisBurst(const FVector3d& SimPos, double Intensity, const FName& Kind, double BaseVx, double BaseVz);
	void EmitWheelFX(int32 WheelIdx, const KineticSim::FSoftWheel& W, const KineticSim::FKineticSoftBodyCar& Car, const KineticSim::FKineticPhysicsWorld& World);

	/** Populate realistic settled crash debris, glass crystals, coolant puddle and initial steam plume for Showcase wrecks. */
	void SeedShowcaseCrashFX(const KineticSim::FKineticSoftBodyCar& Car, const KineticSim::FKineticPhysicsWorld& World);

	/** Tick all particle pools, radiator steam/smoke, coolant puddle growth, and rebuild batched ProceduralMesh quads. */
	void UpdateVFX(
		float DeltaSeconds,
		const KineticSim::FKineticSoftBodyCar& Car,
		const KineticSim::FKineticPhysicsWorld& World,
		const FVector& CameraPosUE,
		const FVector& CameraRightUE,
		const FVector& CameraUpUE);

private:
	struct FSparkParticle
	{
		bool bActive = false;
		bool bHasSplit = false;
		FVector3d Pos = FVector3d::ZeroVector;
		FVector3d Vel = FVector3d::ZeroVector;
		double Life = 0.0;
		double MaxLife = 0.4;
		double Thickness = 0.022;
	};

	struct FCloudParticle
	{
		bool bActive = false;
		FVector3d Pos = FVector3d::ZeroVector;
		FVector3d Vel = FVector3d::ZeroVector;
		double Life = 0.0;
		double MaxLife = 1.5;
		double SizeStart = 0.25;
		double SizeEnd = 1.5;
		double Rot = 0.0;
		double VRot = 0.0;
		FLinearColor Color = FLinearColor::White;
		double MaxOpacity = 0.45;
		double Buoyancy = 0.65;
		double Drag = 1.4;
	};

	struct FWaterDrop
	{
		bool bActive = false;
		FVector3d Pos = FVector3d::ZeroVector;
		FVector3d Vel = FVector3d::ZeroVector;
		double Life = 0.0;
		double MaxLife = 0.5;
		double Scale = 1.0;
	};

	struct FDebrisShard
	{
		bool bActive = false;
		bool bSettled = false;
		FVector3d Pos = FVector3d::ZeroVector;
		FVector3d Vel = FVector3d::ZeroVector;
		FRotator Rot = FRotator::ZeroRotator;
		FVector3d AngVel = FVector3d::ZeroVector;
		FVector3d Scale = FVector3d(0.05, 0.015, 0.04);
		FLinearColor Color = FLinearColor::White;
	};

	static constexpr int32 MaxSparks = 340;
	static constexpr int32 MaxClouds = 220;
	static constexpr int32 MaxDrops = 160;
	static constexpr int32 MaxDebris = 200;
	static constexpr int32 MaxGlassDebris = 140;
	static constexpr int32 MaxSkidQuads = 600;

	TArray<FSparkParticle> Sparks;
	TArray<FCloudParticle> Clouds;
	TArray<FWaterDrop> Drops;
	TArray<FDebrisShard> Debris;
	TArray<FDebrisShard> GlassDebris;
	int32 DebrisCursor = 0;
	int32 GlassDebrisCursor = 0;

	// Coolant / oil puddle state
	bool bPuddleAnchored = false;
	FVector3d PuddlePosSim = FVector3d::ZeroVector;
	double PuddleRadius = 0.0;

	// Skidmarks state
	bool bHasPrevWheel[4] = { false, false, false, false };
	FVector3d PrevWheelGroundSim[4];
	int32 SkidCursor = 0;
	TArray<FVector> SkidVerts;
	TArray<int32> SkidTris;
	TArray<FVector> SkidNorms;
	TArray<FVector2D> SkidUVs;
	TArray<FLinearColor> SkidColors;
	bool bSkidDirty = false;

	UPROPERTY(Transient)
	TObjectPtr<UProceduralMeshComponent> SparkMesh;

	UPROPERTY(Transient)
	TObjectPtr<UProceduralMeshComponent> CloudMesh;

	UPROPERTY(Transient)
	TObjectPtr<UProceduralMeshComponent> WaterDropMesh;

	UPROPERTY(Transient)
	TObjectPtr<UProceduralMeshComponent> DebrisMesh;

	UPROPERTY(Transient)
	TObjectPtr<UProceduralMeshComponent> GlassDebrisMesh;

	UPROPERTY(Transient)
	TObjectPtr<UProceduralMeshComponent> CoolantPuddleMesh;

	UPROPERTY(Transient)
	TObjectPtr<UProceduralMeshComponent> SkidmarkMesh;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInterface> SmokeMat;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInterface> SparkMat;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInterface> PuddleMat;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInterface> SkidMat;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInterface> DebrisMat;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInterface> GlassShardMat;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInterface> WaterDropMat;

	bool bSparkMeshCreated = false;
	bool bCloudMeshCreated = false;
	bool bDropMeshCreated = false;
	bool bDebrisMeshCreated = false;
	bool bGlassMeshCreated = false;
	bool bSkidMeshCreated = false;

	void SpawnSecondaryBounceSpark(const FVector3d& Pos, const FVector3d& Vel);
	void BuildPuddleQuad();
	void StepAndUploadSparks(double Dt, const KineticSim::FKineticPhysicsWorld& World, const FVector& CameraPosUE);
	void StepAndUploadClouds(double Dt, const FVector& CameraPosUE, const FVector& CameraRightUE, const FVector& CameraUpUE);
	void StepAndUploadWaterDrops(double Dt);
	void StepAndUploadDebrisPool(
		TArray<FDebrisShard>& Pool,
		UProceduralMeshComponent* Comp,
		UMaterialInterface* Mat,
		bool& bCreated,
		double Dt,
		double RestY,
		bool bIsCrystal);
};
