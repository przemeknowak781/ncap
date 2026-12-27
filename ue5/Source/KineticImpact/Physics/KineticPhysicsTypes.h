#pragma once

#include "CoreMinimal.h"

namespace KineticSim
{
	constexpr double TICK_DT = 1.0 / 240.0;
	constexpr double SUBSTEP_DT = 1.0 / 960.0;
	constexpr double GRAVITY = 9.81;

	/** Convert simulator coordinates (meters, +X left, +Y up, +Z forward) to UE world coordinates (cm, +X forward, +Y right, +Z up). */
	FORCEINLINE FVector SimToUE(double SimX, double SimY, double SimZ)
	{
		return FVector(SimZ * 100.0, -SimX * 100.0, SimY * 100.0);
	}

	FORCEINLINE FVector SimToUE(const FVector& SimPos)
	{
		return FVector(SimPos.Z * 100.0, -SimPos.X * 100.0, SimPos.Y * 100.0);
	}

	/** Convert simulator direction vector (unitless) to UE direction vector. */
	FORCEINLINE FVector SimDirToUE(double Dx, double Dy, double Dz)
	{
		return FVector(Dz, -Dx, Dy);
	}

	/** Convert UE world coordinates (cm, +X forward, +Y right, +Z up) to simulator coordinates (meters, +X left, +Y up, +Z forward). */
	FORCEINLINE FVector UEToSim(const FVector& UEPos)
	{
		return FVector(-UEPos.Y * 0.01, UEPos.Z * 0.01, UEPos.X * 0.01);
	}

	FORCEINLINE double ClampD(double V, double Lo, double Hi)
	{
		return V < Lo ? Lo : (V > Hi ? Hi : V);
	}

	enum class EBeamType : uint8
	{
		Frame,
		Crumple,
		Cabin,
		Web,
		Strut,
		Wishbone,
		Panel,
		Mount
	};

	enum class EZoneType : uint8
	{
		Front,
		Cabin,
		Rear,
		Engine,
		Suspension
	};

	enum class EJointType : uint8
	{
		None,
		Latch,
		Hinge
	};

	enum class EPanelAxis : uint8
	{
		None,
		FoldU,
		FoldV
	};

	enum class EPartId : uint8
	{
		Chassis = 0,
		FrontBumper,
		Hood,
		DoorFL,
		DoorFR,
		RearBumper,
		WheelFL,
		WheelFR,
		WheelRL,
		WheelRR,
		Count
	};

	enum class ESurfaceType : uint8
	{
		Dry,
		Wet,
		Water,
		Ice,
		Gravel
	};

	struct FSurfaceInfo
	{
		ESurfaceType Type = ESurfaceType::Dry;
		double Mu = 1.02;
		FString Label = TEXT("SUCHY ASFALT");
	};

	struct FWorldBox
	{
		double XMin = 0.0, XMax = 0.0;
		double YMin = 0.0, YMax = 0.0;
		double ZMin = 0.0, ZMax = 0.0;
		double Restitution = 0.08;
		bool bHazard = false;
		FName Kind = TEXT("wall");
	};

	struct FWorldCylinder
	{
		double X = 0.0, Z = 0.0;
		double Radius = 0.24;
		double YMax = 3.6;
		FName Kind = TEXT("pole");
	};

	struct FWorldBump
	{
		double XMin = 0.0, XMax = 0.0;
		double ZCenter = 0.0;
		double HalfLen = 0.72;
		double Height = 0.19;
	};

	struct FWorldRamp
	{
		double XMin = 0.0, XMax = 0.0;
		double ZStart = 0.0, ZEnd = 0.0;
		double Height = 1.45;
	};

	struct FWorldSurfaceZone
	{
		double XMin = 0.0, XMax = 0.0;
		double ZMin = 0.0, ZMax = 0.0;
		FSurfaceInfo Info;
		FLinearColor Tint = FLinearColor(0.12f, 0.23f, 0.37f, 1.0f);
		float Roughness = 0.14f;
	};

	struct FWorldCone
	{
		double X = 0.0, Y = 0.0, Z = 0.0;
		double Vx = 0.0, Vy = 0.0, Vz = 0.0;
		double Rx = 0.0, Rz = 0.0;
		double Vrx = 0.0, Vrz = 0.0;
		bool bKnocked = false;
	};

	struct FWorldSignboard
	{
		double X = 0.0, Z = 0.0;
		FString Text;
		FLinearColor BgColor = FLinearColor(0.06f, 0.09f, 0.16f);
		FLinearColor AccentColor = FLinearColor(0.22f, 0.74f, 0.97f);
	};

	struct FSoftNode
	{
		int32 Index = -1;
		FName Id;
		double X = 0.0, Y = 0.0, Z = 0.0;
		double Vx = 0.0, Vy = 0.0, Vz = 0.0;
		double Fx = 0.0, Fy = 0.0, Fz = 0.0;
		double Lx = 0.0, Ly = 0.0, Lz = 0.0;
		double Mass = 10.0;
		double InvMass = 0.1;
		double Radius = 0.13;
		EPartId PartId = EPartId::Chassis;
		double FoldU = 0.0, FoldV = 0.0;
		EZoneType Zone = EZoneType::Cabin;
		bool bIsWheel = false;
		int32 WheelIndex = -1;
		bool bGroundContact = false;
		double ContactIntensity = 0.0;
		double DamageAccum = 0.0;
		double ScrapeAccum = 0.0;

		// Scratch variables for 960 Hz solver & energy accounting
		double PreX = 0.0, PreY = 0.0, PreZ = 0.0;
		double DampX = 0.0, DampY = 0.0, DampZ = 0.0;
		double DragX = 0.0, DragZ = 0.0;
		double BaseX = 0.0, BaseY = 0.0, BaseZ = 0.0;
		double GuardX = 0.0, GuardY = 0.0, GuardZ = 0.0;
		double BeforeX = 0.0, BeforeY = 0.0, BeforeZ = 0.0;
		double LimitX = 0.0, LimitY = 0.0, LimitZ = 0.0;
		double FreeX = 0.0, FreeY = 0.0, FreeZ = 0.0;
		double WallDelta = 0.0;
		const FWorldBox* Support = nullptr;
		bool bCompacted = false;
		bool bBlockedFront = false;
	};

	struct FSoftBeam
	{
		int32 A = -1;
		int32 B = -1;
		double OrigLen = 1.0;
		double RestLen = 1.0;
		double K = 120000.0;
		double D = 1000.0;
		EPanelAxis PanelAxis = EPanelAxis::None;
		EBeamType Type = EBeamType::Frame;
		EZoneType Zone = EZoneType::Cabin;
		double DeformThreshold = 0.08;
		double PlasticRate = 0.48;
		double MinLenRatio = 0.26;
		double MaxLenRatio = 1.45;
		double BreakThreshold = 0.45;
		EJointType Joint = EJointType::None;
		double ReleaseM = 0.0;
		double Overload = 0.0;
		double YieldM = 0.0;
		bool bBroken = false;
		double Stress = 0.0;
		double DeformRatio = 0.0;
		EPartId PartMount = EPartId::Chassis;
		bool bIsStrut = false;
		double BumpStopLen = 0.0;
		double DroopStopLen = 0.0;

		// Energy tracking state
		bool bHasLastLength = false;
		double LastLength = 0.0;
		double LastX = 0.0, LastY = 0.0, LastZ = 0.0;
		double LastForce = 0.0;
	};

	struct FPanelFracture
	{
		int32 A = -1, B = -1;
		double X = 0.0, Y = 0.0, Z = 0.0;
		double Dx = 0.0, Dy = 0.0, Dz = 0.0;
		double Time = 0.0;
	};

	struct FSoftPart
	{
		FString Label;
		TArray<int32> MountBeamIndices;
		TArray<int32> NodeIndices;
		TArray<FPanelFracture> Fractures;
		bool bDetached = false;
		double Damage = 0.0;
	};

	struct FSoftWheel
	{
		int32 Index = 0;
		FName Id;
		EPartId PartId = EPartId::WheelFL;
		int32 NodeIndex = -1;
		int32 TowerNodeIndex = -1;
		int32 LowerSubNodeIndex = -1;
		int32 AftAnchorNodeIndex = -1;
		int32 FwdAnchorNodeIndex = -1;
		int32 StrutBeamIndex = -1;
		int32 FrontArmBeamIndex = -1;
		int32 RearArmBeamIndex = -1;
		int32 LateralArmBeamIndex = -1;

		double RimDent = 0.0;
		double DentAngle = 0.0;
		double ImpactPulse = 0.0;
		double LeakRate = 0.0;
		double Pressure = 1.0;
		double Toe = 0.0;
		double RideStrutLen = 0.55;
		bool bIsFront = true;
		double Side = 1.0; // +1 left, -1 right
		double Radius = 0.34;
		double SpinAngle = 0.0;
		double AngularVel = 0.0;
		double SteerAngle = 0.0;
		double Compression = 0.0;
		double NormalLoad = 0.0;
		double SlipRatio = 0.0;
		double SlipAngle = 0.0;
		double GripUsage = 0.0;
		double SkidIntensity = 0.0;
		double WaterIntensity = 0.0;
		bool bAquaplaning = false;
		bool bGrounded = false;
		FSurfaceInfo Surface;
		bool bDetached = false;
		bool bDeflated = false;
		double BrakeHeat = 0.0;
		double CamberBend = 0.0;
	};

	struct FCarBasis
	{
		FVector Pos = FVector(0.0, 0.7, 0.0);
		FVector FloorPos = FVector(0.0, 0.28, 0.0);
		FVector Right = FVector(-1.0, 0.0, 0.0);
		FVector Left = FVector(1.0, 0.0, 0.0);
		FVector Up = FVector(0.0, 1.0, 0.0);
		FVector Forward = FVector(0.0, 0.0, 1.0);
		FVector Vel = FVector::ZeroVector;
		double YawRate = 0.0;
	};

	struct FImpactEvent
	{
		double X = 0.0, Y = 0.0, Z = 0.0;
		double Lx = 0.0, Ly = 0.0, Lz = 0.0;
		double Intensity = 0.0;
		FName Kind = TEXT("impact");
	};

	struct FBrakingMeasure
	{
		bool bActive = false;
		FVector2D StartPosXZ = FVector2D::ZeroVector;
		double StartSpeedKmh = 0.0;
		double Distance = 0.0;
		bool bCompleted = false;
		double FinalDistance = 0.0;
		ESurfaceType SurfaceType = ESurfaceType::Dry;
	};

	struct FCrashMetrics
	{
		int32 SelfContacts = 0;
		double MaxPenetrationM = 0.0;
		double SkinPenetrationM = 0.0;
		double RailWorkJ = 0.0;
		int32 PeakContacts = 0;
		double PeakCrushM = 0.0;
		double PeakTime = 0.0;
		double PeakYaw = 0.0;
		TCHAR PeakSide = TEXT('L');
		TArray<double> PeakSectionsM;
		bool bPeakFolded = false;
		double PillarLeftM = 0.0;
		double PillarRightM = 0.0;
	};

	struct FCollisionHit
	{
		bool bHit = false;
		double X = 0.0, Y = 0.0, Z = 0.0;
		double ImpactSpeed = 0.0;
		FName Kind = NAME_None;
		double CrushJ = 0.0;
	};

	struct FBeamStats
	{
		int32 Total = 0;
		int32 Intact = 0;
		int32 Deformed = 0;
		int32 Broken = 0;
	};

	struct FCrashPulseReport
	{
		bool bValid = false;
		double PeakG = 0.0;
		double PeakMs = 0.0;
		double DeltaKmh = 0.0;
		TArray<double> G;
	};

	struct FEnergyReport
	{
		double Initial = 0.0;
		double Remaining = 0.0;
		double External = 0.0;
		double Gravity = 0.0;
		double Elastic = 0.0;
		double Plastic = 0.0;
		double Damping = 0.0;
		double Fracture = 0.0;
		double Contact = 0.0;
		double Ground = 0.0;
		double Limit = 0.0;
		double Barrier = 0.0;
		double Guards = 0.0;
		double SelfContact = 0.0;
		double SelfProjection = 0.0;
		double Projection = 0.0;
		double Integration = 0.0;
		double Residual = 0.0;
		double Stroke = 0.0;
	};
}
