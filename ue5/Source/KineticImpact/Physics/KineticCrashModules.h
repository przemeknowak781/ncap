#pragma once

#include "CoreMinimal.h"
#include "KineticPhysicsTypes.h"

namespace KineticSim
{
	// --- PanelStock ---
	double GetSkinGauge(EPartId Part);
	EPanelAxis DetectPanelAxis(const FSoftNode& A, const FSoftNode& B);
	void RecordShortening(const FSoftBeam& Beam, FSoftNode& A, FSoftNode& B);

	// --- CrashMechanics ---
	struct FCrushStage
	{
		double K;
		double YieldM;
	};
	extern const FCrushStage CRUSH_STAGES[3];

	void CompressRail(FSoftBeam& Beam, double Distance, FCrashMetrics& Metrics);
	void ApplyJoint(FSoftBeam& Beam, FSoftNode& A, FSoftNode& B, const FCarBasis& Basis, double Dt, bool bDamageEnabled);

	struct FPanelContactPair
	{
		int32 NodeA = -1;
		int32 NodeB = -1;
		int32 LinkBeamIndex = -1;
		double Radius = 0.1;
		double K = 100000.0;
		double Damping = 500.0;
	};

	void BuildPanelPairs(const TArray<FSoftNode>& Nodes, const TArray<FSoftBeam>& Beams, TArray<FPanelContactPair>& OutPairs);
	int32 ResolvePanels(TArray<FSoftNode>& Nodes, const TArray<FSoftBeam>& Beams, const TArray<FPanelContactPair>& Pairs);
	double Shortening(const FSoftNode& A, const FSoftNode& B, const FVector& Forward);

	// --- WheelDamage ---
	void StrikeWheel(FSoftWheel& W, const FSoftNode& WheelNode, double DeltaV, double Angle);
	void UpdateWheelDamage(FSoftWheel& W, FSoftNode& WheelNode, const TArray<FSoftBeam>& Beams, double Dt);

	// --- Energy ---
	FORCEINLINE double KineticEnergy(const FSoftNode& N)
	{
		return 0.5 * N.Mass * (N.Vx * N.Vx + N.Vy * N.Vy + N.Vz * N.Vz);
	}

	double StoredBeamEnergy(const FSoftBeam& Beam, double Distance);
	double BeamEnergy(const TArray<FSoftNode>& Nodes, const FCarBasis& Basis, const FSoftBeam& Beam);

	struct FEnergySnapshot
	{
		double Motion = 0.0;
		double Gravity = 0.0;
		double Elastic = 0.0;
	};

	class FEnergyTracker
	{
	public:
		FEnergySnapshot Start;
		double Damping = 0.0;
		double Plastic = 0.0;
		double Fracture = 0.0;
		double Contact = 0.0;
		double Ground = 0.0;
		double Limit = 0.0;
		double Barrier = 0.0;
		double External = 0.0;
		double Guards = 0.0;
		double SelfProjection = 0.0;
		double SelfContact = 0.0;
		double Stroke = 0.0;
		double Projection = 0.0;
		double Integration = 0.0;

		void Reset(const TArray<FSoftNode>& Nodes, const TArray<FSoftBeam>& Beams, const FCarBasis& Basis);
		FEnergyReport BuildReport(const TArray<FSoftNode>& Nodes, const TArray<FSoftBeam>& Beams, const FCarBasis& Basis, const FCrashMetrics& Metrics) const;
	};

	// --- CrashPulse ---
	class FCrashPulseTracker
	{
	public:
		bool bInitialized = false;
		double AxisX = 0.0, AxisY = 0.0, AxisZ = 1.0;
		int32 FloorNodeIndices[4] = { -1, -1, -1, -1 };
		double LastSpeed = 0.0;
		TArray<double> RawSamples;

		void Reset();
		void Initialize(const TArray<FSoftNode>& Nodes, const TMap<FName, int32>& NodeMap, const FCarBasis& Basis);
		void Sample(const TArray<FSoftNode>& Nodes);
		FCrashPulseReport BuildReport() const;
	};

	// --- SelfContact ---
	struct FClosestHit
	{
		double S = 0.0;
		double T = 0.0;
		double X = 0.0, Y = 0.0, Z = 0.0;
	};

	struct FContactEdge
	{
		int32 NodeA = -1;
		int32 NodeB = -1;
		int32 BeamIndex = -1;
		FName Kind;
		bool bPanel = false;
		double Radius = 0.048;
		double X0 = 0.0, X1 = 0.0, Y0 = 0.0, Y1 = 0.0, Z0 = 0.0, Z1 = 0.0;
	};

	struct FActiveEdgeConstraint
	{
		int32 A = -1, B = -1, C = -1, D = -1;
		double Clearance = 0.0;
		double X = 0.0, Y = 0.0, Z = 0.0;
		double S = 0.0, T = 0.0;
		double Mass = 0.0;
		double Target = 0.0;
	};

	struct FEdgePair
	{
		int32 EdgeA = -1;
		int32 EdgeB = -1;
		double Clearance = 0.0;
		bool bSkin = false;
	};

	struct FRailBendJoint
	{
		int32 A = -1, B = -1, C = -1;
		int32 FirstBeam = -1;
		int32 SecondBeam = -1;
		double Ax = 0.0, Ay = 0.0, Az = 0.0;
		double Bx = 0.0, By = 0.0, Bz = 0.0;
		double Cx = 0.0, Cy = 0.0, Cz = 0.0;
		double Inv = 0.0;
		double Target = 0.0;
	};

	class FSelfContactSolver
	{
	public:
		TArray<FContactEdge> Edges;
		TArray<FEdgePair> Pairs;
		TArray<FActiveEdgeConstraint> Active;
		TArray<FRailBendJoint> Bends;
		TArray<int32> ActiveBendIndices;
		TArray<int32> SupportNodeIndices;

		void Build(const TArray<FSoftNode>& Nodes, const TArray<FSoftBeam>& Beams, const TMap<FName, int32>& NodeMap);
		void ResolveEdges(TArray<FSoftNode>& Nodes, const TArray<FSoftBeam>& Beams, double Dt, FCrashMetrics& Metrics);
		void CorrectEdges(TArray<FSoftNode>& Nodes, FEnergyTracker& Energy);
	};
}
