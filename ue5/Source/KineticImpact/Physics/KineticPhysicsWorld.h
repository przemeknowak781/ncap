#pragma once

#include "CoreMinimal.h"
#include "KineticPhysicsTypes.h"
#include "KineticHoneycomb.h"

namespace KineticSim
{
	/** Physics collision & surface environment queried at 960 Hz by FKineticSoftBodyCar. */
	class FKineticPhysicsWorld
	{
	public:
		TArray<FWorldSurfaceZone> SurfaceZones;
		TArray<FWorldBox> Boxes;
		TArray<FWorldCylinder> Cylinders;
		TArray<FWorldBump> Bumps;
		TArray<FWorldRamp> Ramps;
		TArray<FWorldCone> Cones;
		TArray<FWorldSignboard> Signboards;
		bool bHasHoneycomb = false;
		FKineticHoneycomb Honeycomb;

		bool bHasBrakingLine = false;
		double BrakingLineXMin = 0.0, BrakingLineXMax = 0.0, BrakingLineZ = 0.0;

		void Clear();
		void AddConcreteBarrier(double Cx, double Cz, double Width, double Height, double Depth, bool bHazard = true, FName Kind = TEXT("wall"));
		void AddHoneycomb(double LeftX, double BackingZ);
		void AddSteelPole(double X, double Z, double Radius = 0.24, double Height = 3.6);
		void AddSpeedBump(double XMin, double XMax, double ZCenter, double HalfLen, double Height);
		void AddRamp(double XMin, double XMax, double ZStart, double ZEnd, double Height);
		void AddSurfaceZone(double XMin, double XMax, double ZMin, double ZMax, ESurfaceType Type, double Mu, const FString& Label, const FLinearColor& Tint, float Roughness);
		void AddCone(double X, double Z);
		void AddSignboard(double X, double Z, const FString& Text, const FLinearColor& Bg, const FLinearColor& Accent);
		void SetBrakingLine(double XMin, double XMax, double Z);

		double GetGroundHeight(double X, double Z) const;
		FVector GetGroundNormal(double X, double Z) const;
		FSurfaceInfo GetSurfaceAt(double X, double Z) const;
		FCollisionHit ResolveNodeCollision(FSoftNode& Node, double Dt);
		void UpdateCones(double Dt);
		int32 GetKnockedConesCount() const;
	};
}
