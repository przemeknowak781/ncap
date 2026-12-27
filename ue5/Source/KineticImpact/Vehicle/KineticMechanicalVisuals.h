#pragma once

#include "CoreMinimal.h"
#include "Physics/KineticSoftBodyCar.h"

class UProceduralMeshComponent;
class UMaterialInterface;
class UStaticMesh;

namespace KineticMech
{
	/** Live deforming template mesh piece (port of CoolingPack.js batch()). */
	struct FDeformTemplatePart
	{
		int32 SectionIdx = 0;
		TArray<FVector3d> RestPosSim;
		TArray<int32> Indices;
		TArray<FVector2D> UVs;
		TArray<FLinearColor> Colors;
		TArray<FVector> OutPosUE;
		TArray<FVector> OutNormUE;
	};

	/** Complete deforming engine-bay cooling pack: radiator core, twin-fan shroud, slam panel, strut brace, coolant hose. */
	struct FCoolingPackVisual
	{
		FDeformTemplatePart RadiatorCore;
		FDeformTemplatePart FanShroud;
		FDeformTemplatePart SlamPanel;
		FDeformTemplatePart TowerBrace;
		FDeformTemplatePart CoolantHose;
		FVector3d Mounts[6];
		double Pressure[3] = { 0.0, 0.0, 0.0 };
		bool bBuilt = false;

		void Build(
			UProceduralMeshComponent* Comp,
			UMaterialInterface* FinMat,
			UMaterialInterface* PolymerMat,
			UMaterialInterface* MetalMat,
			UMaterialInterface* RubberMat);

		void Update(
			UProceduralMeshComponent* Comp,
			const KineticSim::FKineticSoftBodyCar& Car,
			const FVector3d& EnginePosSim,
			const FQuat& EngineQuatSim,
			FVector3d BraceL,
			FVector3d BraceR);
	};

	/** Profiled tire + imported forged BMW rim + brake rotor + 6-piston caliper state per wheel. */
	struct FWheelVisualState
	{
		// Tire lathe rest vertices in SIM wheel local coords (+X axial, +Y up, +Z fwd)
		bool bLastWorn = false;
		TArray<FVector3d> TireRestPosSim;
		TArray<FVector3d> TireRestNormSim;
		TArray<int32> TireIndicesUE;
		TArray<FVector2D> TireUVs;
		TArray<FVector> TireOutPosUE;
		TArray<FVector> TireOutNormUE;
		TArray<FLinearColor> TireColors;
		bool bTireFlattened = false;

		// Imported BMW forged rim vertices in SIM wheel local coords (for DentRim!)
		bool bHasImportedRim = false;
		double LastDent = -1.0;
		double LastDentAngle = 0.0;
		TArray<FVector3d> RimRestPosSim;
		TArray<FVector3d> RimRestNormSim;
		TArray<int32> RimIndicesUE;
		TArray<FVector2D> RimUVs;
		TArray<FVector> RimOutPosUE;
		TArray<FVector> RimOutNormUE;
		TArray<FLinearColor> RimColors;

		// Imported rotor vertices
		bool bHasImportedRotor = false;
	};

	/** Exact 25-point profiled tire lathe (WheelDetail.js) with 8 mm (new) vs 1.6 mm (worn) groove depth. */
	void BuildProfiledTire(FWheelVisualState& State, double Side, bool bWorn, UProceduralMeshComponent* WheelComp, UMaterialInterface* TireMat);

	/** Contact-patch flattening + vertical load squash + sidewall bulge (WheelDetail.js flattenTire). */
	void UpdateFlattenedTire(FWheelVisualState& State, const KineticSim::FSoftWheel& W, double LoadSquash, UProceduralMeshComponent* WheelComp);

	/** Outer rim barrel denting at material angle dentAngle with analytic normal bend (WheelDetail.js dentRim). */
	void UpdateDentedRim(FWheelVisualState& State, const KineticSim::FSoftWheel& W, UProceduralMeshComponent* WheelComp);

	/** Build 6-piston red M brake caliper onto a dedicated non-spinning component (front vs rear exact WheelDetail.js pose). */
	void BuildCaliperMesh(UProceduralMeshComponent* CaliperComp, double Side, bool bIsFront, UMaterialInterface* CaliperMat);

	/** 3-point headlamp cover deformation anchor check (Headlamps.js fitLamp). */
	struct FLampCoverAnchor
	{
		int32 VertIndex = -1;
		FVector3d RestSim = FVector3d::ZeroVector;
	};

	struct FHeadlampState
	{
		double Side = 1.0; // +1 left, -1 right
		FLampCoverAnchor Anchors[3];
		bool bBound = false;
		FVector3d LiveOffsetSim = FVector3d::ZeroVector;
		bool bIntactCover = true;
	};

	void BindHeadlampCovers(FHeadlampState Lamps[2], const TArray<FVector3d>& CoverRestPosSim);
	void EvaluateHeadlampCovers(
		FHeadlampState Lamps[2],
		const TArray<FVector3d>& CoverLivePosSim,
		const KineticSim::FCarBasis& Basis,
		const FVector3d& RefOrigin);
}
