#pragma once

#include "CoreMinimal.h"
#include "Physics/KineticSoftBodyCar.h"
#include "KineticMeshGeometry.h"

class UProceduralMeshComponent;
class UMaterialInterface;

namespace KineticDeform
{
	struct FFoldSample
	{
		double X = 0.0, Y = 1.0, Z = 0.0;
		double U = 0.0, V = 0.0;
		double Skew = 0.0, Tilt = 0.0;
	};

	struct FFoldEval
	{
		double X = 0.0, Y = 1.0, Z = 0.0;
		double Height = 0.0;
		double Crease = 0.0;
	};

	struct FDetachGridBinding
	{
		bool bValid = false;
		int32 I00 = 0, I10 = 0, I01 = 0, I11 = 0;
		int32 Rows = 0, Cols = 0;
		TArray<int32> Grid;       // Rows * Cols node indices
		TArray<double> RestHeight;
		TArray<double> Dx, Dy, Dz, Height, Damage, Scrape;
		TArray<FFoldSample> Field;

		double RestL1 = 1.0, RestL2 = 1.0;
		double U1x = 1.0, U1y = 0.0, U1z = 0.0;
		double Nx = 0.0, Ny = 1.0, Nz = 0.0;
		double U2x = 0.0, U2y = 0.0, U2z = 1.0;

		// Per-vertex local coords and bilinear grid binding
		TArray<double> C1, C2, H;
		TArray<int32> Cell;
		TArray<double> U, V;
	};

	struct FEngineOBB
	{
		double Cx = 0.0, Cy = 0.44, Cz = 1.19;
		double Lx = 1.0, Ly = 0.0, Lz = 0.0;
		double Ux = 0.0, Uy = 1.0, Uz = 0.0;
		double Fx = 0.0, Fy = 0.0, Fz = 1.0;
		double Hx = 0.30, Hy = 0.25, Hz = 0.35;
	};

	struct FWheelEnvelope
	{
		bool bValid = false;
		double Fx = 0.0, Fy = 0.0, Fz = 1.0;
		double X = 0.0, Y = 0.0, Z = 0.0;
		double Ax = 1.0, Ay = 0.0, Az = 0.0;
		double Side = 1.0;
		double Bulge = 0.0;
	};

	struct FFractureBankVert
	{
		int32 CornerIndex = 0; // index into non-indexed triangle corner array
		double Weight = 0.0;
	};

	struct FPanelShellState
	{
		bool bBuilt = false;
		int32 BuiltBankCount = -1;
		bool bBuiltSplit = false;
		int32 InnerSectionIdx = -1;
		int32 RimSectionIdx = -1;
		double Gauge = 0.0;

		TArray<int32> Sources;          // vertex index in active front buffer
		TArray<int32> InnerIndices;     // reversed winding
		TArray<TPair<int32, int32>> BoundaryPairs;
		TArray<int32> RimIndices;

		// Scratch UE buffers
		TArray<FVector> InnerPosUE, InnerNormUE;
		TArray<FVector2D> InnerUVs;
		TArray<FLinearColor> InnerColors;
		TArray<FVector> RimPosUE, RimNormUE;
		TArray<FVector2D> RimUVs;
		TArray<FLinearColor> RimColors;
	};

	/** Complete Stage 7 deformable body mesh entry (exact port of CarVisuals.js skinnedMeshes entry). */
	struct FSkinnedBodyEntry
	{
		FString Name;
		int32 FrontSectionIdx = -1;
		KineticSim::EPartId PartId = KineticSim::EPartId::Chassis;
		bool bIsGlass = false;
		bool bIsPaint = false;
		bool bIsWindshield = false;
		bool bIsRearGlass = false;
		bool bIsSideGlassLeft = false;
		bool bIsSideGlassRight = false;
		bool bIsLampCover = false;
		double BuckleAmp = 0.016;
		UMaterialInterface* Material = nullptr;

		// Base indexed mesh in sim rest space
		int32 BaseVertCount = 0;
		TArray<int32> BaseIndices;
		TArray<FVector3d> RestPos;
		TArray<FVector3d> RelPos; // RestPos - RefOrigin
		TArray<FVector3d> RestNorm;
		TArray<FVector2D> BaseUVs;
		TArray<double> BuckleVal;

		// 4-nearest structural cage RBF weights with 5th-neighbor Voronoi seam cutoff
		TArray<int32> K0, K1, K2, K3;
		TArray<float> W0, W1, W2, W3;

		// Optional panel detach/fold grid binding
		FDetachGridBinding DetachBind;

		// Live deformed base buffers in SIM meters
		TArray<FVector3d> LivePosSim;
		TArray<FVector3d> LiveNormSim;
		TArray<double> LiveDmg;
		TArray<double> LiveScrape;
		TArray<double> LiveFold;
		TArray<FVector3d> NormalScratch;

		// Fracture tearing state (promotes front mesh to non-indexed corners when panel fractures occur)
		bool bHasFracturedTopology = false;
		TArray<TArray<FFractureBankVert>> FractureBanks;
		TArray<FVector3d> NonIdxPosSim;
		TArray<FVector3d> NonIdxNormSim;
		TArray<double> NonIdxDmg;
		TArray<double> NonIdxScrape;
		TArray<double> NonIdxFold;
		TArray<int32> NonIdxTris;
		TArray<FVector2D> NonIdxUVs;

		// Two-sided sheet-metal inner primer + cut thickness edges
		FPanelShellState Shell;

		// UE output scratch buffers
		TArray<FVector> OutPosUE;
		TArray<FVector> OutNormUE;
		TArray<FLinearColor> OutColors;

		double LooseLiftYSim = 0.0;
		bool bVisible = true;
	};

	// --- Core Algorithms ---
	void BuildPartGrid(const KineticSim::FKineticSoftBodyCar& Car, KineticSim::EPartId PartId, TArray<TArray<int32>>& OutGrid);

	void InitSkinnedEntry(
		FSkinnedBodyEntry& Entry,
		const KineticGeo::FWeldedMesh& Welded,
		const KineticSim::FKineticSoftBodyCar& Car,
		const TArray<int32>& CageNodeIndices,
		const FVector3d& RefOrigin);

	void ComputeDetachGridBinding(
		const TArray<FVector3d>& RestPos,
		const TArray<TArray<int32>>& NodeGrid,
		const TArray<KineticSim::FSoftNode>& Nodes,
		FDetachGridBinding& OutBind);

	double InterpolateGrid(const TArray<double>& Values, int32 CellIdx, int32 Stride, double U, double V);

	void UpdateFoldField(FDetachGridBinding& DB, const TArray<KineticSim::FSoftNode>& Nodes);
	void FoldAt(const FDetachGridBinding& DB, int32 VertIdx, KineticSim::EPartId PartId, FFoldEval& Out);

	FWheelEnvelope ComputeWheelEnvelope(const KineticSim::FSoftWheel& W, const KineticSim::FSoftNode& WNode, const KineticSim::FCarBasis& Basis);
	void ClearWheel(FVector3d& Point, const FWheelEnvelope& W, bool bOverTread);

	void ShadeFolds(FSkinnedBodyEntry& Entry);

	void UpdateFractures(
		FSkinnedBodyEntry& Entry,
		const TArray<KineticSim::FPanelFracture>& Cuts,
		const KineticSim::FKineticSoftBodyCar& Car,
		UProceduralMeshComponent* BodyMesh);

	void UpdatePanelShell(
		FSkinnedBodyEntry& Entry,
		UProceduralMeshComponent* BodyMesh,
		int32& InOutNextSectionIdx,
		UMaterialInterface* InnerPrimerMat,
		UMaterialInterface* CutMetalMat,
		UMaterialInterface* PolymerMat);

	void SupportLoosePanels(
		TArray<FSkinnedBodyEntry>& Entries,
		const KineticSim::FKineticSoftBodyCar& Car,
		const KineticSim::FKineticPhysicsWorld& World);
}
