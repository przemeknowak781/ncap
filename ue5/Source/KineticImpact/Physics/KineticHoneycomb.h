#pragma once

#include "CoreMinimal.h"
#include "KineticPhysicsTypes.h"

namespace KineticSim
{
	struct FHoneycombCell
	{
		double X = 0.0;
		double Y = 0.0;
		double Dy = 0.0;
		bool bBumper = false;
		double Depth = 0.45;
		double Stroke = 0.0;
		double CoreN = 0.0;
		double BumperN = 0.0;
		double Request = 0.0;
	};

	/** UN R94 Annex 9 deformable aluminum honeycomb barrier (14 x 10 independent cells). */
	class FKineticHoneycomb
	{
	public:
		double Left = 0.0;
		double BackingZ = 66.54;
		double Bottom = 0.2;
		int32 Cols = 14;
		int32 Rows = 10;
		double WorkJ = 0.0;
		double MaxStroke = 0.0;
		int32 Revision = 0;
		TArray<FHoneycombCell> Cells;

		FKineticHoneycomb() = default;
		FKineticHoneycomb(double InLeft, double InBackingZ);

		void Initialize(double InLeft, double InBackingZ);
		bool Supports(const FSoftNode& Node) const;
		FCollisionHit Resolve(FSoftNode& Node, double Dt = SUBSTEP_DT);
		double Cost(const FHoneycombCell& Cell, double Distance) const;
	};
}
