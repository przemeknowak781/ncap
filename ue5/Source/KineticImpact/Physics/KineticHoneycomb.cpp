#include "KineticHoneycomb.h"

namespace KineticSim
{
	FKineticHoneycomb::FKineticHoneycomb(double InLeft, double InBackingZ)
	{
		Initialize(InLeft, InBackingZ);
	}

	void FKineticHoneycomb::Initialize(double InLeft, double InBackingZ)
	{
		Left = InLeft;
		BackingZ = InBackingZ;
		Bottom = 0.2;
		Cols = 14;
		Rows = 10;
		WorkJ = 0.0;
		MaxStroke = 0.0;
		Revision = 0;
		Cells.Reset(Cols * Rows);

		for (int32 J = 0; J < Rows; ++J)
		{
			const bool bBumper = J < 5;
			const double Dy = (bBumper ? 0.33 : 0.32) / 5.0;
			for (int32 I = 0; I < Cols; ++I)
			{
				const double Area = Dy / static_cast<double>(Cols);
				FHoneycombCell Cell;
				Cell.X = Left + (static_cast<double>(I) + 0.5) / static_cast<double>(Cols);
				Cell.Y = Bottom + (bBumper ? 0.0 : 0.33) + (static_cast<double>(J % 5) + 0.5) * Dy;
				Cell.Dy = Dy;
				Cell.bBumper = bBumper;
				Cell.Depth = bBumper ? 0.54 : 0.45;
				Cell.Stroke = 0.0;
				Cell.CoreN = 342000.0 * Area;
				Cell.BumperN = 1711000.0 * Area;
				Cell.Request = 0.0;
				Cells.Add(Cell);
			}
		}
	}

	bool FKineticHoneycomb::Supports(const FSoftNode& Node) const
	{
		if (Node.Z + Node.Radius < BackingZ - 0.065)
		{
			return false;
		}
		for (const FHoneycombCell& C : Cells)
		{
			if (C.Stroke < C.Depth * 0.88 - 1e-9)
			{
				continue;
			}
			const double Dz = FMath::Max(0.0, BackingZ - C.Depth + C.Stroke - Node.Z);
			const double Dx = Node.X - C.X;
			const double Dy = Node.Y - C.Y;
			if (Dx * Dx + Dy * Dy + Dz * Dz <= Node.Radius * Node.Radius + 1e-9)
			{
				return true;
			}
		}
		return false;
	}

	double FKineticHoneycomb::Cost(const FHoneycombCell& Cell, double Distance) const
	{
		const double Core = FMath::Min(Distance, FMath::Max(0.0, 0.45 * 0.88 - Cell.Stroke));
		return Core * Cell.CoreN + (Distance - Core) * Cell.BumperN;
	}

	FCollisionHit FKineticHoneycomb::Resolve(FSoftNode& Node, double Dt)
	{
		FCollisionHit Result;
		const double R = Node.Radius;
		const double Advance = Node.Vz * Dt;
		if (Node.Vz <= 0.0 || Node.Z + R <= BackingZ - 0.54 || Node.Z > BackingZ ||
			Node.X < Left - R || Node.X > Left + 1.0 + R ||
			Node.Y < Bottom - R || Node.Y > Bottom + 0.65 + R)
		{
			return Result;
		}

		double Demand = 0.0;
		double Penetration = 0.0;
		double Blocked = 0.0;

		for (FHoneycombCell& C : Cells)
		{
			C.Request = 0.0;
			const double Dx = Node.X - C.X;
			const double Dy = Node.Y - C.Y;
			const double D2 = R * R - Dx * Dx - Dy * Dy;
			if (D2 <= 0.0)
			{
				continue;
			}
			const double Gap = BackingZ - C.Depth + C.Stroke - Node.Z;
			const double Overlap = FMath::Min(Advance, FMath::Sqrt(D2) - Gap);
			if (Overlap <= 0.0)
			{
				continue;
			}
			Penetration = FMath::Max(Penetration, Overlap);
			C.Request = FMath::Min(Overlap, C.Depth * 0.88 - C.Stroke);
			Blocked = FMath::Max(Blocked, Overlap - C.Request);
			Demand += Cost(C, C.Request);
		}

		if (Penetration == 0.0)
		{
			return Result;
		}

		const double Speed = Node.Vz;
		const double Budget = 0.5 * Node.Mass * Speed * Speed;
		const double Fraction = Demand > Budget ? Budget / Demand : 1.0;
		double Used = 0.0;
		Blocked = FMath::Max(Blocked, Penetration * (1.0 - Fraction));

		for (FHoneycombCell& C : Cells)
		{
			if (C.Request <= 0.0)
			{
				continue;
			}
			const double Travel = C.Request * Fraction;
			Used += Cost(C, Travel);
			C.Stroke += Travel;
			MaxStroke = FMath::Max(MaxStroke, C.Stroke);
		}

		if (Used > 0.0)
		{
			++Revision;
			WorkJ += Used;
		}

		Node.Z -= Blocked;
		Node.Vz = Blocked > 1e-8 ? 0.0 : FMath::Sqrt(FMath::Max(0.0, Speed * Speed - 2.0 * Used / Node.Mass));

		Result.bHit = true;
		Result.X = Node.X;
		Result.Y = Node.Y;
		Result.Z = Node.Z + R;
		Result.ImpactSpeed = Speed;
		Result.Kind = TEXT("honeycomb");
		Result.CrushJ = Used;
		return Result;
	}
}
