#include "KineticPhysicsWorld.h"

namespace KineticSim
{
	void FKineticPhysicsWorld::Clear()
	{
		SurfaceZones.Reset();
		Boxes.Reset();
		Cylinders.Reset();
		Bumps.Reset();
		Ramps.Reset();
		Cones.Reset();
		Signboards.Reset();
		bHasHoneycomb = false;
		bHasBrakingLine = false;
	}

	void FKineticPhysicsWorld::AddConcreteBarrier(double Cx, double Cz, double Width, double Height, double Depth, bool bHazard, FName Kind)
	{
		FWorldBox B;
		B.XMin = Cx - Width * 0.5;
		B.XMax = Cx + Width * 0.5;
		B.YMin = 0.0;
		B.YMax = Height;
		B.ZMin = Cz - Depth * 0.5;
		B.ZMax = Cz + Depth * 0.5;
		B.Restitution = 0.08;
		B.bHazard = bHazard;
		B.Kind = Kind;
		Boxes.Add(B);
	}

	void FKineticPhysicsWorld::AddHoneycomb(double LeftX, double BackingZ)
	{
		Honeycomb.Initialize(LeftX, BackingZ);
		bHasHoneycomb = true;
	}

	void FKineticPhysicsWorld::AddSteelPole(double X, double Z, double Radius, double Height)
	{
		FWorldCylinder C;
		C.X = X;
		C.Z = Z;
		C.Radius = Radius;
		C.YMax = Height;
		C.Kind = TEXT("pole");
		Cylinders.Add(C);
	}

	void FKineticPhysicsWorld::AddSpeedBump(double XMin, double XMax, double ZCenter, double HalfLen, double Height)
	{
		FWorldBump B;
		B.XMin = XMin;
		B.XMax = XMax;
		B.ZCenter = ZCenter;
		B.HalfLen = HalfLen;
		B.Height = Height;
		Bumps.Add(B);
	}

	void FKineticPhysicsWorld::AddRamp(double XMin, double XMax, double ZStart, double ZEnd, double Height)
	{
		FWorldRamp R;
		R.XMin = XMin;
		R.XMax = XMax;
		R.ZStart = ZStart;
		R.ZEnd = ZEnd;
		R.Height = Height;
		Ramps.Add(R);
	}

	void FKineticPhysicsWorld::AddSurfaceZone(double XMin, double XMax, double ZMin, double ZMax, ESurfaceType Type, double Mu, const FString& Label, const FLinearColor& Tint, float Roughness)
	{
		FWorldSurfaceZone Z;
		Z.XMin = XMin;
		Z.XMax = XMax;
		Z.ZMin = ZMin;
		Z.ZMax = ZMax;
		Z.Info.Type = Type;
		Z.Info.Mu = Mu;
		Z.Info.Label = Label;
		Z.Tint = Tint;
		Z.Roughness = Roughness;
		SurfaceZones.Add(Z);
	}

	void FKineticPhysicsWorld::AddCone(double X, double Z)
	{
		FWorldCone C;
		C.X = X;
		C.Y = 0.0;
		C.Z = Z;
		Cones.Add(C);
	}

	void FKineticPhysicsWorld::AddSignboard(double X, double Z, const FString& Text, const FLinearColor& Bg, const FLinearColor& Accent)
	{
		FWorldSignboard S;
		S.X = X;
		S.Z = Z;
		S.Text = Text;
		S.BgColor = Bg;
		S.AccentColor = Accent;
		Signboards.Add(S);
	}

	void FKineticPhysicsWorld::SetBrakingLine(double XMin, double XMax, double Z)
	{
		bHasBrakingLine = true;
		BrakingLineXMin = XMin;
		BrakingLineXMax = XMax;
		BrakingLineZ = Z;
	}

	double FKineticPhysicsWorld::GetGroundHeight(double X, double Z) const
	{
		double H = 0.0;

		for (const FWorldBump& B : Bumps)
		{
			if (X >= B.XMin && X <= B.XMax)
			{
				const double Dz = FMath::Abs(Z - B.ZCenter);
				if (Dz < B.HalfLen)
				{
					const double Bh = B.Height * FMath::Cos((Dz / B.HalfLen) * (UE_PI * 0.5));
					if (Bh > H) H = Bh;
				}
			}
		}

		for (const FWorldRamp& R : Ramps)
		{
			if (X >= R.XMin && X <= R.XMax && Z >= R.ZStart && Z <= R.ZEnd)
			{
				const double T = (Z - R.ZStart) / (R.ZEnd - R.ZStart);
				const double Rh = T * R.Height;
				if (Rh > H) H = Rh;
			}
		}

		return H;
	}

	FVector FKineticPhysicsWorld::GetGroundNormal(double X, double Z) const
	{
		constexpr double Eps = 0.08;
		const double HL = GetGroundHeight(X - Eps, Z);
		const double HR = GetGroundHeight(X + Eps, Z);
		const double HD = GetGroundHeight(X, Z - Eps);
		const double HU = GetGroundHeight(X, Z + Eps);
		double Nx = HL - HR;
		double Ny = 2.0 * Eps;
		double Nz = HD - HU;
		const double Len = FMath::Sqrt(Nx * Nx + Ny * Ny + Nz * Nz);
		if (Len < 1e-12) return FVector(0.0, 1.0, 0.0);
		return FVector(Nx / Len, Ny / Len, Nz / Len);
	}

	FSurfaceInfo FKineticPhysicsWorld::GetSurfaceAt(double X, double Z) const
	{
		for (int32 I = SurfaceZones.Num() - 1; I >= 0; --I)
		{
			const FWorldSurfaceZone& S = SurfaceZones[I];
			if (X >= S.XMin && X <= S.XMax && Z >= S.ZMin && Z <= S.ZMax)
			{
				return S.Info;
			}
		}
		return FSurfaceInfo();
	}

	FCollisionHit FKineticPhysicsWorld::ResolveNodeCollision(FSoftNode& Node, double Dt)
	{
		FCollisionHit FaceHit;
		if (bHasHoneycomb)
		{
			FaceHit = Honeycomb.Resolve(Node, Dt);
		}
		FCollisionHit Hit = FaceHit;

		for (const FWorldBox& B : Boxes)
		{
			const double Cx = ClampD(Node.X, B.XMin, B.XMax);
			const double Cy = ClampD(Node.Y, B.YMin, B.YMax);
			const double Cz = ClampD(Node.Z, B.ZMin, B.ZMax);

			const double Dx = Node.X - Cx;
			const double Dy = Node.Y - Cy;
			const double Dz = Node.Z - Cz;
			const double DistSq = Dx * Dx + Dy * Dy + Dz * Dz;

			if (DistSq < Node.Radius * Node.Radius)
			{
				double Nx = 0.0, Ny = 0.0, Nz = 0.0, Pen = 0.0;
				if (DistSq > 1e-8)
				{
					const double Dist = FMath::Sqrt(DistSq);
					Nx = Dx / Dist;
					Ny = Dy / Dist;
					Nz = Dz / Dist;
					Pen = Node.Radius - Dist;
				}
				else
				{
					const double DXMin = FMath::Abs(Node.X - B.XMin);
					const double DXMax = FMath::Abs(B.XMax - Node.X);
					const double DZMin = FMath::Abs(Node.Z - B.ZMin);
					const double DZMax = FMath::Abs(B.ZMax - Node.Z);
					const double DYMax = FMath::Abs(B.YMax - Node.Y);
					const double M = FMath::Min(FMath::Min(DXMin, DXMax), FMath::Min(FMath::Min(DZMin, DZMax), DYMax));
					if (M == DZMin)      { Nz = -1.0; Pen = DZMin + Node.Radius; }
					else if (M == DZMax) { Nz =  1.0; Pen = DZMax + Node.Radius; }
					else if (M == DXMin) { Nx = -1.0; Pen = DXMin + Node.Radius; }
					else if (M == DXMax) { Nx =  1.0; Pen = DXMax + Node.Radius; }
					else                 { Ny =  1.0; Pen = DYMax + Node.Radius; }
				}

				Node.X += Nx * Pen;
				Node.Y += Ny * Pen;
				Node.Z += Nz * Pen;

				const double Vn = Node.Vx * Nx + Node.Vy * Ny + Node.Vz * Nz;
				if (Vn < 0.0)
				{
					const double ImpactSpeed = -Vn;
					const double E = (Nz == -1.0 && B.Kind == TEXT("wall")) ? 0.0 : B.Restitution;
					if (E == 0.0 && Nz == -1.0)
					{
						Node.Support = &B;
					}
					Node.Vx -= (1.0 + E) * Vn * Nx;
					Node.Vy -= (1.0 + E) * Vn * Ny;
					Node.Vz -= (1.0 + E) * Vn * Nz;
					const double NewVn = Node.Vx * Nx + Node.Vy * Ny + Node.Vz * Nz;
					const double Tx = Node.Vx - NewVn * Nx;
					const double Ty = Node.Vy - NewVn * Ny;
					const double Tz = Node.Vz - NewVn * Nz;
					Node.Vx -= Tx * 0.25;
					Node.Vy -= Ty * 0.25;
					Node.Vz -= Tz * 0.25;

					Hit.bHit = true;
					Hit.X = Cx;
					Hit.Y = Cy;
					Hit.Z = Cz;
					Hit.ImpactSpeed = ImpactSpeed;
					Hit.Kind = B.Kind;
					Hit.CrushJ = 0.0;
				}
			}
		}

		for (const FWorldCylinder& C : Cylinders)
		{
			if (Node.Y - Node.Radius > C.YMax) continue;
			const double Dx = Node.X - C.X;
			const double Dz = Node.Z - C.Z;
			const double MinDist = C.Radius + Node.Radius;
			const double DistSq = Dx * Dx + Dz * Dz;
			if (DistSq < MinDist * MinDist && DistSq > 1e-8)
			{
				const double Dist = FMath::Sqrt(DistSq);
				const double Nx = Dx / Dist;
				const double Nz = Dz / Dist;
				const double Pen = MinDist - Dist;
				Node.X += Nx * Pen;
				Node.Z += Nz * Pen;
				const double Vn = Node.Vx * Nx + Node.Vz * Nz;
				if (Vn < 0.0)
				{
					const double ImpactSpeed = -Vn;
					Node.Vx -= 1.06 * Vn * Nx;
					Node.Vz -= 1.06 * Vn * Nz;
					Hit.bHit = true;
					Hit.X = C.X + Nx * C.Radius;
					Hit.Y = Node.Y;
					Hit.Z = C.Z + Nz * C.Radius;
					Hit.ImpactSpeed = ImpactSpeed;
					Hit.Kind = C.Kind;
					Hit.CrushJ = 0.0;
				}
			}
		}

		for (FWorldCone& Cn : Cones)
		{
			if (Node.Y > 0.9) continue;
			const double Dx = Cn.X - Node.X;
			const double Dz = Cn.Z - Node.Z;
			const double DistSq = Dx * Dx + Dz * Dz;
			const double RSum = Node.Radius + 0.22;
			if (DistSq < RSum * RSum && DistSq > 1e-6)
			{
				const double D = FMath::Sqrt(DistSq);
				const double Nx = Dx / D;
				const double Nz = Dz / D;
				const double Spd = FMath::Sqrt(Node.Vx * Node.Vx + Node.Vz * Node.Vz);
				Cn.Vx = Node.Vx * 1.15 + Nx * (3.0 + Spd * 0.35);
				Cn.Vy = 2.0 + Spd * 0.22;
				Cn.Vz = Node.Vz * 1.15 + Nz * (3.0 + Spd * 0.35);
				Cn.Vrx = (FMath::FRand() - 0.5) * 14.0;
				Cn.Vrz = (FMath::FRand() - 0.5) * 14.0;
				Cn.bKnocked = true;
			}
		}

		if (FaceHit.bHit && Hit.Kind != FaceHit.Kind)
		{
			Hit.CrushJ = FaceHit.CrushJ;
		}
		return Hit;
	}

	void FKineticPhysicsWorld::UpdateCones(double Dt)
	{
		for (FWorldCone& Cn : Cones)
		{
			if (!Cn.bKnocked) continue;
			Cn.Vy -= GRAVITY * Dt;
			Cn.X += Cn.Vx * Dt;
			Cn.Y += Cn.Vy * Dt;
			Cn.Z += Cn.Vz * Dt;
			Cn.Rx += Cn.Vrx * Dt;
			Cn.Rz += Cn.Vrz * Dt;
			if (Cn.Y < 0.14)
			{
				Cn.Y = 0.14;
				Cn.Vy *= -0.35;
				Cn.Vx *= 0.85;
				Cn.Vz *= 0.85;
				Cn.Vrx *= 0.82;
				Cn.Vrz *= 0.82;
			}
		}
	}

	int32 FKineticPhysicsWorld::GetKnockedConesCount() const
	{
		int32 Count = 0;
		for (const FWorldCone& Cn : Cones)
		{
			if (Cn.bKnocked) ++Count;
		}
		return Count;
	}
}
