#pragma once

#include "CoreMinimal.h"
#include "Components/SceneComponent.h"
#include "Physics/KineticPhysicsTypes.h"
#include "KineticVFXComponent.generated.h"

class UProceduralMeshComponent;
class UPointLightComponent;
class UMaterialInterface;

namespace KineticSim
{
	class FKineticSoftBodyCar;
	class FKineticPhysicsWorld;
}

/**
 * KINETIC IMPACT — UE 5.8 Cinematic Automotive FX Engine
 * 1. Camera-aligned velocity-stretched HDR spark ribbons, secondary ember showers & asphalt bounce splitting
 * 2. Dynamic Lumen Impact Spark Flash Light (flickering amber-gold candela pulse on fenders/barrier/asphalt)
 * 3. Dynamic Red Brake-Light Glow Light illuminating wet/dry asphalt behind BMW M3 taillights
 * 4. Dual-tone turbulent curling volumetric smoke & high-pressure radiator steam billboards (DepthFade soft particles)
 * 5. Water splash droplet arcs for wet asphalt & aquaplaning
 * 6. Dual-pool 3D tumbling crash debris (curved 8-vertex twisted sheet-metal strips + faceted tempered glass crystals)
 * 7. Spreading mirror-reflective iridescent glycol coolant / oil puddle beneath ruptured radiator
 * 8. Persistent tire skidmarks on asphalt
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
		double Drag,
		double CurlAmp = 0.45);
	void EmitWaterSplash(const FVector3d& SimPos, double Vx, double Vy, double Vz, int32 Count);
	void EmitDebrisBurst(const FVector3d& SimPos, double Intensity, const FName& Kind, double BaseVx, double BaseVz);
	void EmitWheelFX(int32 WheelIdx, const KineticSim::FSoftWheel& W, const KineticSim::FKineticSoftBodyCar& Car, const KineticSim::FKineticPhysicsWorld& World);

	/** Populate realistic settled crash debris, glass crystals, coolant puddle, ember settle and hood-seam steam plume for Showcase wrecks. */
	void SeedShowcaseCrashFX(const KineticSim::FKineticSoftBodyCar& Car, const KineticSim::FKineticPhysicsWorld& World);

	/** Tick all particle pools, dynamic Lumen lights, radiator steam/smoke, coolant puddle growth, and rebuild batched ProceduralMesh geometry. */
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
		bool bIsEmber = false;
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
		double CurlAmp = 0.45;
		double CurlPhase = 0.0;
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
		float BendAmount = 0.65f;
		float TwistAmount = 0.45f;
	};

	static constexpr int32 MaxSparks = 460;
	static constexpr int32 MaxClouds = 260;
	static constexpr int32 MaxDrops = 160;
	static constexpr int32 MaxDebris = 220;
	static constexpr int32 MaxGlassDebris = 160;
	static constexpr int32 MaxSkidQuads = 600;

	TArray<FSparkParticle> Sparks;
	TArray<FCloudParticle> Clouds;
	TArray<FWaterDrop> Drops;
	TArray<FDebrisShard> Debris;
	TArray<FDebrisShard> GlassDebris;
	int32 DebrisCursor = 0;
	int32 GlassDebrisCursor = 0;

	// Monotonic FX clock for turbulent wind curl & spark light flicker
	double SimVFXTime = 0.0;

	// Dynamic Lumen Impact Spark Flash Light state
	double ImpactFlashTimer = 0.0;
	double ImpactFlashDuration = 0.11;
	double ImpactFlashPeakIntensity = 0.0;
	FVector ImpactFlashPosUE = FVector::ZeroVector;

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
	TObjectPtr<UPointLightComponent> ImpactFlashLight;

	UPROPERTY(Transient)
	TObjectPtr<UPointLightComponent> BrakeGlowLight;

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
	void UpdateDynamicLights(double Dt, const KineticSim::FKineticSoftBodyCar& Car);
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
