#pragma once

#include "CoreMinimal.h"
#include "KineticPhysicsTypes.h"
#include "KineticCrashModules.h"
#include "KineticPhysicsWorld.h"

namespace KineticSim
{
	struct FNodeOpts
	{
		double Radius = 0.13;
		EPartId PartId = EPartId::Chassis;
		EZoneType Zone = EZoneType::Cabin;
		bool bIsWheel = false;
		int32 WheelIndex = -1;
	};

	struct FBeamCfg
	{
		EBeamType Type = EBeamType::Frame;
		EZoneType Zone = EZoneType::Cabin;
		double K = 120000.0;
		double D = -1.0; // if < 0, computed from Zeta
		double Zeta = 0.30;
		double RestLen = -1.0; // if < 0, computed from node distance
		double DeformThreshold = 0.08;
		double PlasticRate = 0.48;
		double MinLenRatio = 0.26;
		double MaxLenRatio = 1.45;
		double BreakThreshold = 0.45;
		EJointType Joint = EJointType::None;
		double ReleaseM = 0.0;
		double YieldM = 0.0;
		EPartId PartMount = EPartId::Chassis;
		bool bIsStrut = false;
		double BumpStopLen = 0.0;
		double DroopStopLen = 0.0;
	};

	struct FFirstContact
	{
		bool bValid = false;
		double Time = 0.0;
		double SpeedKmh = 0.0;
		FName Kind = NAME_None;
	};

	/** Complete 960 Hz Node-Beam Soft-Body BMW M3 GTS Vehicle Physics Engine. */
	class FKineticSoftBodyCar
	{
	public:
		TArray<FSoftNode> Nodes;
		TMap<FName, int32> NodeMap;
		TArray<FSoftBeam> Beams;
		TSet<uint64> BeamPairSet;
		TArray<FSoftWheel> Wheels;
		FSoftPart Parts[static_cast<int32>(EPartId::Count)];

		// Driver aids & tire condition
		bool bAbsEnabled = true;
		bool bEspEnabled = true;
		bool bWornTires = false;

		// Control inputs
		double Throttle = 0.0;
		double Brake = 0.0;
		double SteerInput = 0.0;
		double SteerAngle = 0.0;
		bool bHandbrake = false;
		bool bHasCruiseTarget = false;
		double CruiseTargetSpeed = 0.0;

		// Live telemetry
		double SpeedMs = 0.0;
		double SpeedKmh = 0.0;
		double Rpm = 850.0;
		FString Gear = TEXT("N");
		double RollDeg = 0.0;
		double PitchDeg = 0.0;
		double LiveG = 0.0;
		double LatG = 0.0;
		double LongG = 0.0;
		double PeakG = 0.0;
		FVector PrevCabinVel = FVector::ZeroVector;
		FVector FilteredAccel = FVector::ZeroVector;

		// Failure & safety systems
		bool bWindshieldShattered = false;
		FVector WindshieldImpactLocal = FVector(0.25, 0.92, 0.85);
		bool bRearGlassShattered = false;
		bool bSideGlassLeftShattered = false;
		bool bSideGlassRightShattered = false;
		bool bAirbagsDeployed = false;
		double AirbagDeployTime = -1.0;
		bool bRadiatorDamaged = false;
		bool bEngineAlive = true;
		bool bHeadlightLeftBroken = false;
		bool bHeadlightRightBroken = false;
		bool bAquaplaningActive = false;
		bool bAbsActive = false;
		bool bEspActive = false;

		FSurfaceInfo CurrentSurface;
		TArray<FImpactEvent> ImpactEvents;

		bool bMajorCrashDetected = false;
		double MajorCrashSpeedKmh = 0.0;
		double MajorCrashTime = 0.0;
		double ElapsedTime = 0.0;
		FBrakingMeasure BrakingMeasure;
		FCarBasis Basis;

		double TotalMass = 0.0;
		FVector SpawnPos = FVector(0.0, 0.03, 0.0);
		double SpawnYaw = 0.0;

		// Sub-solvers & metrics
		FSelfContactSolver SelfContact;
		TArray<FPanelContactPair> ContactPairs;
		double PendingTime = 0.0;
		FFirstContact FirstContact;
		FCrashPulseTracker Pulse;
		bool bEnergyInitialized = false;
		FEnergyTracker Energy;
		FCrashMetrics CrashMetrics;

		FKineticSoftBodyCar();

		void Reset(const FVector& Pos = FVector(0.0, 0.03, 0.0), double Yaw = 0.0);
		void SetInitialVelocity(double InSpeedKmh);
		void Step(double FrameDt, FKineticPhysicsWorld& World);

		double GetZoneIntegrity(EZoneType Zone) const;
		FBeamStats GetBeamStats() const;
		double GetKineticEnergyKJ() const;
		double GetEquivalentDropMeters(double InSpeedKmh = -1.0) const;
		const FSoftNode* FindNode(FName Id) const;
		FSoftNode* FindNodeMutable(FName Id);

	private:
		int32 AddNode(FName Id, double Lx, double Ly, double Lz, double Mass, const FNodeOpts& Opts = FNodeOpts());
		int32 AddBeam(FName IdA, FName IdB, const FBeamCfg& Cfg);
		void LinkWideSlice(const FName S[6], const FBeamCfg& Cfg);
		void LinkWideSlicePair(const FName SA[6], const FName SB[6], const FBeamCfg& Cfg, const FCrushStage* RailStage = nullptr);
		void LinkPanelGrid(const TArray<TArray<FName>>& GridIds, const FBeamCfg& Cfg);
		void RefineFront();
		void BuildTopology();
		void BuildDetachablePanels();

		void Tick240Hz(double ClampedDt, FKineticPhysicsWorld& World);
		void Substep960Hz(double Dt, FKineticPhysicsWorld& World, double InThrottle, double InBrake);
		void ApplyInternalRigidCollisions();
		void ApplyAntiRollBar(int32 IdxL, int32 IdxR, double KArb);
		void ApplyWheelTireForces(const FKineticPhysicsWorld& World, double InThrottle, double InBrake, double Dt);
		void UpdateBasis(double Dt);
		void UpdateTelemetry(double Dt, double InThrottle);
		void UpdatePartStates();
	};
}
