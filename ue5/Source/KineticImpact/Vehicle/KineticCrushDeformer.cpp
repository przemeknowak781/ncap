#include "KineticCrushDeformer.h"
#include "Physics/KineticCrashModules.h"
#include "ProceduralMeshComponent.h"

using namespace KineticSim;
using namespace KineticGeo;

namespace KineticDeform
{
	static FORCEINLINE double Sat(double X) { return X < 0.0 ? 0.0 : (X > 1.0 ? 1.0 : X); }

	static FORCEINLINE double Smoothstep(double Edge0, double Edge1, double X)
	{
		const double T = Sat((X - Edge0) / FMath::Max(1e-9, Edge1 - Edge0));
		return T * T * (3.0 - 2.0 * T);
	}

	static FORCEINLINE double Ridge(double Distance, double Width)
	{
		const double T = Distance / Width;
		return 1.0 / (1.0 + T * T);
	}

	void BuildPartGrid(const FKineticSoftBodyCar& Car, EPartId PartId, TArray<TArray<int32>>& OutGrid)
	{
		OutGrid.Reset();
		auto AddRow = [&](std::initializer_list<const TCHAR*> Names)
		{
			TArray<int32> Row;
			for (const TCHAR* Nm : Names)
			{
				const int32* Found = Car.NodeMap.Find(FName(Nm));
				Row.Add(Found ? *Found : 0);
			}
			OutGrid.Add(MoveTemp(Row));
		};

		switch (PartId)
		{
		case EPartId::FrontBumper:
			AddRow({ TEXT("fb_0_0"), TEXT("fb_0_1"), TEXT("fb_0_2"), TEXT("fb_0_3"), TEXT("fb_0_4") });
			AddRow({ TEXT("fb_1_0"), TEXT("fb_1_1"), TEXT("fb_1_2"), TEXT("fb_1_3"), TEXT("fb_1_4") });
			break;
		case EPartId::Hood:
			AddRow({ TEXT("hd_0_0"), TEXT("hd_0_1"), TEXT("hd_0_2") });
			AddRow({ TEXT("hd_1_0"), TEXT("hd_1_1"), TEXT("hd_1_2") });
			AddRow({ TEXT("hd_2_0"), TEXT("hd_2_1"), TEXT("hd_2_2") });
			break;
		case EPartId::DoorFL:
			AddRow({ TEXT("dl_0_0"), TEXT("dl_0_1"), TEXT("dl_0_2") });
			AddRow({ TEXT("dl_1_0"), TEXT("dl_1_1"), TEXT("dl_1_2") });
			break;
		case EPartId::DoorFR:
			AddRow({ TEXT("dr_0_2"), TEXT("dr_0_1"), TEXT("dr_0_0") });
			AddRow({ TEXT("dr_1_2"), TEXT("dr_1_1"), TEXT("dr_1_0") });
			break;
		case EPartId::RearBumper:
			AddRow({ TEXT("rb_0_0"), TEXT("rb_0_1"), TEXT("rb_0_2") });
			AddRow({ TEXT("rb_1_0"), TEXT("rb_1_1"), TEXT("rb_1_2") });
			break;
		default:
			break;
		}
	}

	void ComputeDetachGridBinding(
		const TArray<FVector3d>& RestPos,
		const TArray<TArray<int32>>& NodeGrid,
		const TArray<FSoftNode>& Nodes,
		FDetachGridBinding& OutBind)
	{
		OutBind = FDetachGridBinding();
		if (NodeGrid.Num() < 2 || NodeGrid[0].Num() < 2) return;

		OutBind.bValid = true;
		OutBind.Rows = NodeGrid.Num();
		OutBind.Cols = NodeGrid[0].Num();
		const int32 Rows = OutBind.Rows;
		const int32 Cols = OutBind.Cols;

		OutBind.I00 = NodeGrid[0][0];
		OutBind.I10 = NodeGrid[0][Cols - 1];
		OutBind.I01 = NodeGrid[Rows - 1][0];
		OutBind.I11 = NodeGrid[Rows - 1][Cols - 1];

		OutBind.Grid.Reserve(Rows * Cols);
		for (int32 R = 0; R < Rows; ++R)
		{
			for (int32 C = 0; C < Cols; ++C) OutBind.Grid.Add(NodeGrid[R][C]);
		}

		const FSoftNode& N00 = Nodes[OutBind.I00];
		const FSoftNode& N10 = Nodes[OutBind.I10];
		const FSoftNode& N01 = Nodes[OutBind.I01];
		const FSoftNode& N11 = Nodes[OutBind.I11];

		const double Rcx = (N00.Lx + N10.Lx + N01.Lx + N11.Lx) * 0.25;
		const double Rcy = (N00.Ly + N10.Ly + N01.Ly + N11.Ly) * 0.25;
		const double Rcz = (N00.Lz + N10.Lz + N01.Lz + N11.Lz) * 0.25;

		double U1x = ((N10.Lx + N11.Lx) - (N00.Lx + N01.Lx)) * 0.5;
		double U1y = ((N10.Ly + N11.Ly) - (N00.Ly + N01.Ly)) * 0.5;
		double U1z = ((N10.Lz + N11.Lz) - (N00.Lz + N01.Lz)) * 0.5;
		const double L1 = FMath::Max(1e-9, FMath::Sqrt(U1x * U1x + U1y * U1y + U1z * U1z));
		U1x /= L1; U1y /= L1; U1z /= L1;

		const double T2x = ((N01.Lx + N11.Lx) - (N00.Lx + N10.Lx)) * 0.5;
		const double T2y = ((N01.Ly + N11.Ly) - (N00.Ly + N10.Ly)) * 0.5;
		const double T2z = ((N01.Lz + N11.Lz) - (N00.Lz + N10.Lz)) * 0.5;

		double Nx = U1y * T2z - U1z * T2y;
		double Ny = U1z * T2x - U1x * T2z;
		double Nz = U1x * T2y - U1y * T2x;
		const double NL = FMath::Max(1e-9, FMath::Sqrt(Nx * Nx + Ny * Ny + Nz * Nz));
		Nx /= NL; Ny /= NL; Nz /= NL;

		double U2x = Ny * U1z - Nz * U1y;
		double U2y = Nz * U1x - Nx * U1z;
		double U2z = Nx * U1y - Ny * U1x;
		const double L2 = FMath::Max(1e-9, FMath::Sqrt(U2x * U2x + U2y * U2y + U2z * U2z));
		U2x /= L2; U2y /= L2; U2z /= L2;

		OutBind.RestL1 = L1;
		OutBind.RestL2 = L2;
		OutBind.U1x = U1x; OutBind.U1y = U1y; OutBind.U1z = U1z;
		OutBind.Nx = Nx;   OutBind.Ny = Ny;   OutBind.Nz = Nz;
		OutBind.U2x = U2x; OutBind.U2y = U2y; OutBind.U2z = U2z;

		const int32 GLen = OutBind.Grid.Num();
		OutBind.RestHeight.SetNumUninitialized(GLen);
		OutBind.Dx.SetNumZeroed(GLen);
		OutBind.Dy.SetNumZeroed(GLen);
		OutBind.Dz.SetNumZeroed(GLen);
		OutBind.Height.SetNumZeroed(GLen);
		OutBind.Damage.SetNumZeroed(GLen);
		OutBind.Scrape.SetNumZeroed(GLen);
		OutBind.Field.SetNum(GLen);

		for (int32 J = 0; J < GLen; ++J)
		{
			const FSoftNode& N = Nodes[OutBind.Grid[J]];
			OutBind.RestHeight[J] = (N.Lx - Rcx) * Nx + (N.Ly - Rcy) * Ny + (N.Lz - Rcz) * Nz;
		}

		const int32 Count = RestPos.Num();
		OutBind.C1.SetNumUninitialized(Count);
		OutBind.C2.SetNumUninitialized(Count);
		OutBind.H.SetNumUninitialized(Count);
		OutBind.Cell.SetNumUninitialized(Count);
		OutBind.U.SetNumUninitialized(Count);
		OutBind.V.SetNumUninitialized(Count);

		for (int32 I = 0; I < Count; ++I)
		{
			const double Rx = RestPos[I].X - Rcx;
			const double Ry = RestPos[I].Y - Rcy;
			const double Rz = RestPos[I].Z - Rcz;
			const double C1 = Rx * U1x + Ry * U1y + Rz * U1z;
			const double C2 = Rx * U2x + Ry * U2y + Rz * U2z;
			OutBind.C1[I] = C1;
			OutBind.C2[I] = C2;
			OutBind.H[I]  = Rx * Nx + Ry * Ny + Rz * Nz;

			// gridBinding(c1, c2, l1, l2, rows, cols)
			const double X = Sat(C1 / L1 + 0.5) * static_cast<double>(Cols - 1);
			const double Y = Sat(C2 / L2 + 0.5) * static_cast<double>(Rows - 1);
			const int32 Ci = FMath::Min(Cols - 2, FMath::FloorToInt(X));
			const int32 Cj = FMath::Min(Rows - 2, FMath::FloorToInt(Y));
			OutBind.Cell[I] = Cj * Cols + Ci;
			OutBind.U[I] = X - static_cast<double>(Ci);
			OutBind.V[I] = Y - static_cast<double>(Cj);
		}
	}

	void InitSkinnedEntry(
		FSkinnedBodyEntry& Entry,
		const FWeldedMesh& Welded,
		const FKineticSoftBodyCar& Car,
		const TArray<int32>& CageNodeIndices,
		const FVector3d& RefOrigin)
	{
		const int32 Count = Welded.Pos.Num();
		Entry.BaseVertCount = Count;
		Entry.BaseIndices = Welded.Indices;
		Entry.RestPos = Welded.Pos;
		Entry.RestNorm = Welded.Norm;

		Entry.BaseUVs.SetNumUninitialized(Count);
		for (int32 I = 0; I < Count; ++I)
		{
			Entry.BaseUVs[I] = FVector2D(Welded.UV[I].X, Welded.UV[I].Y);
		}

		Entry.RelPos.SetNumUninitialized(Count);
		Entry.BuckleVal.SetNumUninitialized(Count);
		Entry.K0.SetNumUninitialized(Count);
		Entry.K1.SetNumUninitialized(Count);
		Entry.K2.SetNumUninitialized(Count);
		Entry.K3.SetNumUninitialized(Count);
		Entry.W0.SetNumUninitialized(Count);
		Entry.W1.SetNumUninitialized(Count);
		Entry.W2.SetNumUninitialized(Count);
		Entry.W3.SetNumUninitialized(Count);

		const int32 CLen = CageNodeIndices.Num();
		TArray<FVector3d> CageL;
		CageL.SetNumUninitialized(CLen);
		for (int32 J = 0; J < CLen; ++J)
		{
			const FSoftNode& CN = Car.Nodes[CageNodeIndices[J]];
			CageL[J] = FVector3d(CN.Lx, CN.Ly, CN.Lz);
		}

		constexpr double SigmaSq = 0.085;
		for (int32 I = 0; I < Count; ++I)
		{
			const FVector3d& V = Welded.Pos[I];
			Entry.RelPos[I] = V - RefOrigin;
			Entry.BuckleVal[I] = SmoothMetalBuckle(V.X, V.Y, V.Z);

			double D0 = 1e18, D1 = 1e18, D2 = 1e18, D3 = 1e18, D4 = 1e18;
			int32 I0 = 0, I1 = 0, I2 = 0, I3 = 0;

			for (int32 J = 0; J < CLen; ++J)
			{
				const double DSq = FVector3d::DistSquared(V, CageL[J]);
				if (DSq < D4) D4 = FMath::Max(DSq, D3);
				if (DSq < D0)      { D3 = D2; I3 = I2; D2 = D1; I2 = I1; D1 = D0; I1 = I0; D0 = DSq; I0 = J; }
				else if (DSq < D1) { D3 = D2; I3 = I2; D2 = D1; I2 = I1; D1 = DSq; I1 = J; }
				else if (DSq < D2) { D3 = D2; I3 = I2; D2 = DSq; I2 = J; }
				else if (DSq < D3) { D3 = DSq; I3 = J; }
			}

			// Exact 5th-neighbor Voronoi seam cutoff on front (vz > 0.4)
			const double Cutoff = Sat((V.Z - 0.4) * 2.0) / FMath::Pow(D4 + SigmaSq + 1e-7, 1.65);
			const double W0 = 1.0 / FMath::Pow(D0 + SigmaSq, 1.65) - Cutoff;
			const double W1 = 1.0 / FMath::Pow(D1 + SigmaSq, 1.65) - Cutoff;
			const double W2 = 1.0 / FMath::Pow(D2 + SigmaSq, 1.65) - Cutoff;
			const double W3 = 1.0 / FMath::Pow(D3 + SigmaSq, 1.65) - Cutoff;
			const double WSum = FMath::Max(1e-12, W0 + W1 + W2 + W3);

			Entry.K0[I] = I0; Entry.K1[I] = I1; Entry.K2[I] = I2; Entry.K3[I] = I3;
			Entry.W0[I] = static_cast<float>(W0 / WSum);
			Entry.W1[I] = static_cast<float>(W1 / WSum);
			Entry.W2[I] = static_cast<float>(W2 / WSum);
			Entry.W3[I] = static_cast<float>(W3 / WSum);
		}

		// Optional panel detach grid binding
		if (Entry.PartId != EPartId::Chassis)
		{
			TArray<TArray<int32>> Grid;
			BuildPartGrid(Car, Entry.PartId, Grid);
			if (Grid.Num() >= 2)
			{
				ComputeDetachGridBinding(Entry.RestPos, Grid, Car.Nodes, Entry.DetachBind);
			}
		}

		Entry.LivePosSim.SetNumZeroed(Count);
		Entry.LiveNormSim.SetNumZeroed(Count);
		Entry.LiveDmg.SetNumZeroed(Count);
		Entry.LiveScrape.SetNumZeroed(Count);
		Entry.LiveFold.SetNumZeroed(Count);
		Entry.NormalScratch.SetNumZeroed(Count);
		Entry.OutPosUE.SetNumZeroed(Count);
		Entry.OutNormUE.SetNumZeroed(Count);
		Entry.OutColors.SetNumZeroed(Count);
	}

	double InterpolateGrid(const TArray<double>& Values, int32 CellIdx, int32 Stride, double U, double V)
	{
		return (1.0 - V) * ((1.0 - U) * Values[CellIdx] + U * Values[CellIdx + 1])
			+ V * ((1.0 - U) * Values[CellIdx + Stride] + U * Values[CellIdx + Stride + 1]);
	}

	void UpdateFoldField(FDetachGridBinding& DB, const TArray<FSoftNode>& Nodes)
	{
		if (!DB.bValid) return;
		const int32 GLen = DB.Grid.Num();
		const int32 Cols = DB.Cols;

		for (int32 I = 0; I < GLen; ++I)
		{
			const FSoftNode& N = Nodes[DB.Grid[I]];
			FFoldSample& V = DB.Field[I];
			V.X = V.Y = V.Z = 0.0;
			V.U = N.FoldU;
			V.V = N.FoldV;
			const int32 L = (I % Cols == 0) ? I : I - 1;
			const int32 R = ((I + 1) % Cols == 0) ? I : I + 1;
			const int32 A = (I < Cols) ? I : I - Cols;
			const int32 B = (I + Cols >= GLen) ? I : I + Cols;
			V.Skew = (R != L) ? (Nodes[DB.Grid[R]].FoldV - Nodes[DB.Grid[L]].FoldV) / static_cast<double>(R - L) : 0.0;
			V.Tilt = (B != A) ? (Nodes[DB.Grid[A]].FoldU - Nodes[DB.Grid[B]].FoldU) * static_cast<double>(Cols) / static_cast<double>(B - A) : 0.0;
		}

		for (int32 I = 0; I < GLen - Cols; ++I)
		{
			if ((I + 1) % Cols == 0) continue;
			const FSoftNode& A = Nodes[DB.Grid[I]];
			const FSoftNode& B = Nodes[DB.Grid[I + 1]];
			const FSoftNode& C = Nodes[DB.Grid[I + Cols]];
			const FSoftNode& D = Nodes[DB.Grid[I + Cols + 1]];
			const double X = D.X - A.X, Y = D.Y - A.Y, Z = D.Z - A.Z;
			const double U = C.X - B.X, V = C.Y - B.Y, W = C.Z - B.Z;
			const double Nx = Y * W - Z * V;
			const double Ny = Z * U - X * W;
			const double Nz = X * V - Y * U;
			const double Inv = 1.0 / FMath::Max(1e-9, FMath::Sqrt(Nx * Nx + Ny * Ny + Nz * Nz));
			const int32 Corners[4] = { I, I + 1, I + Cols, I + Cols + 1 };
			for (int32 J : Corners)
			{
				DB.Field[J].X += Nx * Inv;
				DB.Field[J].Y += Ny * Inv;
				DB.Field[J].Z += Nz * Inv;
			}
		}
	}

	void FoldAt(const FDetachGridBinding& DB, int32 VertIdx, EPartId PartId, FFoldEval& Out)
	{
		const int32 J = DB.Cell[VertIdx];
		const double S = DB.U[VertIdx];
		const double T = DB.V[VertIdx];
		const int32 Cols = DB.Cols;
		const FFoldSample& A = DB.Field[J];
		const FFoldSample& B = DB.Field[J + 1];
		const FFoldSample& C = DB.Field[J + Cols];
		const FFoldSample& D = DB.Field[J + Cols + 1];

		const double Wa = (1.0 - S) * (1.0 - T);
		const double Wb = S * (1.0 - T);
		const double Wc = (1.0 - S) * T;
		const double Wd = S * T;

		const double Across = A.U * Wa + B.U * Wb + C.U * Wc + D.U * Wd;
		const double Along  = A.V * Wa + B.V * Wb + C.V * Wc + D.V * Wd;
		const double Nx = A.X * Wa + B.X * Wb + C.X * Wc + D.X * Wd;
		const double Ny = A.Y * Wa + B.Y * Wb + C.Y * Wc + D.Y * Wd;
		const double Nz = A.Z * Wa + B.Z * Wb + C.Z * Wc + D.Z * Wd;
		const double Inv = 1.0 / FMath::Max(1e-9, FMath::Sqrt(Nx * Nx + Ny * Ny + Nz * Nz));
		Out.X = Nx * Inv;
		Out.Y = Ny * Inv;
		Out.Z = Nz * Inv;
		Out.Height = 0.0;
		Out.Crease = 0.0;

		if (FMath::Max(Across, Along) < 0.012) return;

		const bool bHood = (PartId == EPartId::Hood);
		const bool bDoor = (PartId == EPartId::DoorFL || PartId == EPartId::DoorFR);
		const double X = (static_cast<double>(J % Cols) + S) / static_cast<double>(Cols - 1);
		const double Y = (static_cast<double>(J / Cols) + T) / static_cast<double>(DB.Rows - 1);
		const double Flex = FMath::Sqrt(Sat((Along - 0.012) / 0.38));
		const double Pinch = FMath::Sqrt(Sat((Across - 0.012) / 0.38));
		const double Bow = 0.5 - FMath::Abs(X - 0.5);
		const double Skew = A.Skew * Wa + B.Skew * Wb + C.Skew * Wc + D.Skew * Wd;
		const double Tilt = A.Tilt * Wa + B.Tilt * Wb + C.Tilt * Wc + D.Tilt * Wd;
		const double Crest = 0.42 + 0.20 * Bow + 0.08 * Skew + 0.055 * Flex;
		const double Dy = Y - Crest;
		const double Lip = Ridge(Dy, 0.038) - 0.58 * Ridge(Dy + 0.089, 0.049);
		const double Slack = Ridge(Y - (0.22 + 0.12 * Bow - 0.09 * Skew), 0.065);
		const double Dx = X - (0.42 + 0.28 * Y - 0.24 * Tilt);
		const double Pleat = Ridge(Dx, 0.035) - 0.54 * Ridge(Dx - 0.085, 0.041);
		const double Taper = Sat(7.0 * X) * Sat(7.0 * (1.0 - X)) * Sat(8.0 * Y) * Sat(8.0 * (1.0 - Y));
		const double Ripple = bHood ? (Lip + 0.72 * Slack) : (Ridge(Y - 0.48 - 0.14 * Skew, 0.11) - 0.44);

		Out.Height = Taper * ((bHood ? 0.087 : 0.038) * Flex * Ripple + (bDoor ? 0.042 : 0.052) * Pinch * Pleat);
		Out.Crease = Taper * (Flex * (bHood ? (Lip + 0.35 * Slack) : Ripple) + Pinch * Pleat);
	}

	FWheelEnvelope ComputeWheelEnvelope(const FSoftWheel& W, const FSoftNode& WNode, const FCarBasis& Basis)
	{
		FWheelEnvelope Env;
		if (W.bDetached) return Env;
		Env.bValid = true;
		const double U = FMath::Sin(W.CamberBend), C = FMath::Cos(W.CamberBend);
		const double L = FMath::Cos(W.SteerAngle) * C, F = -FMath::Sin(W.SteerAngle) * C;
		const double Sn = FMath::Sin(W.SteerAngle), Cs = FMath::Cos(W.SteerAngle);
		const double Load = W.bGrounded ? W.Compression * 0.045 : 0.0;

		Env.Fx = Sn * Basis.Left.X + Cs * Basis.Forward.X;
		Env.Fy = Sn * Basis.Left.Y + Cs * Basis.Forward.Y;
		Env.Fz = Sn * Basis.Left.Z + Cs * Basis.Forward.Z;
		Env.X = WNode.X;
		Env.Y = WNode.Y - Load * 0.28;
		Env.Z = WNode.Z;
		Env.Ax = L * Basis.Left.X + U * Basis.Up.X + F * Basis.Forward.X;
		Env.Ay = L * Basis.Left.Y + U * Basis.Up.Y + F * Basis.Forward.Y;
		Env.Az = L * Basis.Left.Z + U * Basis.Up.Z + F * Basis.Forward.Z;
		Env.Side = W.Side;
		Env.Bulge = (1.0 - W.Pressure) * 0.023;
		return Env;
	}

	void ClearWheel(FVector3d& Point, const FWheelEnvelope& W, bool bOverTread)
	{
		if (!W.bValid) return;
		const double X = Point.X - W.X, Y = Point.Y - W.Y, Z = Point.Z - W.Z;
		const double RMax = bOverTread ? 0.6 : 0.42;
		const double D2 = X * X + Y * Y + Z * Z;
		if (D2 > RMax * RMax) return;

		const double Axial = X * W.Ax + Y * W.Ay + Z * W.Az;
		const double Lateral = Axial * W.Side;
		const double Out = 0.11 + W.Bulge - Lateral;
		const double Inside = 0.185 + W.Bulge + Lateral;

		if (bOverTread && Out > -0.09 && Inside > -0.09)
		{
			const double Forward = X * W.Fx + Y * W.Fy + Z * W.Fz;
			const double Height2 = D2 - Axial * Axial - Forward * Forward;
			const double Travel = FMath::Sqrt(FMath::Max(0.0, 0.354 * 0.354 - Height2));
			if (Forward >= Travel || Forward < -0.3 || Height2 >= 0.354 * 0.354) return;
			const double Shift = (Travel - Forward) * FMath::Min(1.0, 1.0 + FMath::Min(Out, Inside) / 0.09);
			Point.X += W.Fx * Shift;
			Point.Y += W.Fy * Shift;
			Point.Z += W.Fz * Shift;
			return;
		}
		if (Out <= 0.0 || Inside <= 0.0) return;

		const double Rx = X - Axial * W.Ax, Ry = Y - Axial * W.Ay, Rz = Z - Axial * W.Az;
		const double Radius = FMath::Sqrt(Rx * Rx + Ry * Ry + Rz * Rz);
		if (Radius >= 0.354) return;

		if ((!bOverTread && FMath::Min(Out, Inside) < 0.354 - Radius) || Radius < 1e-8)
		{
			const double Shift = (Out < Inside ? Out : -Inside) * W.Side;
			Point.X += W.Ax * Shift;
			Point.Y += W.Ay * Shift;
			Point.Z += W.Az * Shift;
		}
		else
		{
			const double K = 0.354 / Radius - 1.0;
			Point.X += Rx * K;
			Point.Y += Ry * K;
			Point.Z += Rz * K;
		}
	}

	void ShadeFolds(FSkinnedBodyEntry& Entry)
	{
		const int32 N = Entry.BaseVertCount;
		TArray<FVector3d>& Scratch = Entry.NormalScratch;
		Scratch.SetNumZeroed(N);

		const TArray<int32>& Ids = Entry.BaseIndices;
		const TArray<FVector3d>& Pos = Entry.LivePosSim;
		for (int32 T = 0; T + 2 < Ids.Num(); T += 3)
		{
			const int32 A = Ids[T], B = Ids[T + 1], C = Ids[T + 2];
			const FVector3d D = Pos[B] - Pos[A];
			const FVector3d E = Pos[C] - Pos[A];
			const FVector3d Fn = FVector3d::CrossProduct(D, E);
			Scratch[A] += Fn;
			Scratch[B] += Fn;
			Scratch[C] += Fn;
		}

		for (int32 V = 0; V < N; ++V)
		{
			const double Blend = FMath::Min(0.9, (Entry.LiveDmg[V] - 0.04) * 2.4);
			if (Blend <= 0.0) continue;
			const double Len = Scratch[V].Size();
			if (Len < 1e-10) continue;
			FVector3d Blended = Entry.LiveNormSim[V] * (1.0 - Blend) + (Scratch[V] / Len) * Blend;
			const double BL = Blended.Size();
			if (BL > 1e-6) Entry.LiveNormSim[V] = Blended / BL;
		}
	}

	static void ComputeFractureBanks(const FSkinnedBodyEntry& Entry, const FPanelFracture& Cut, TArray<FFractureBankVert>& OutBanks)
	{
		OutBanks.Reset();
		const TArray<FVector3d>& Pos = Entry.RestPos;
		const TArray<int32>& Ids = Entry.BaseIndices;

		int32 Nearest = 0;
		double BestDist2 = 1e18;
		const FVector3d CutP(Cut.X, Cut.Y, Cut.Z);
		for (int32 I = 0; I < Pos.Num(); ++I)
		{
			const double D2 = FVector3d::DistSquared(Pos[I], CutP);
			if (D2 < BestDist2) { BestDist2 = D2; Nearest = I; }
		}
		if (BestDist2 > 0.3 * 0.3) return;

		const FVector3d Origin = Pos[Nearest];
		auto PlaneVal = [&Cut](double U, double V, double W) -> double
		{
			return U * Cut.Dx + V * Cut.Dy + W * Cut.Dz + 0.009 * FMath::Sin(52.0 * U + 31.0 * V + 43.0 * W);
		};

		for (int32 T = 0; T + 2 < Ids.Num(); T += 3)
		{
			const FVector3d C = ((Pos[Ids[T]] + Pos[Ids[T + 1]] + Pos[Ids[T + 2]]) / 3.0) - Origin;
			const double Sign = PlaneVal(C.X, C.Y, C.Z) < 0.0 ? -1.0 : 1.0;
			for (int32 J = T; J < T + 3; ++J)
			{
				const FVector3d D = Pos[Ids[J]] - Origin;
				const double R2 = D.SizeSquared();
				if (R2 >= 0.24 * 0.24) continue;
				const double Taper = FMath::Max(0.0, 1.0 - FMath::Abs(PlaneVal(D.X, D.Y, D.Z)) / 0.105) * (1.0 - R2 / (0.24 * 0.24));
				if (Taper > 0.0)
				{
					OutBanks.Add({ J, Sign * Taper });
				}
			}
		}
	}

	void UpdateFractures(
		FSkinnedBodyEntry& Entry,
		const TArray<FPanelFracture>& Cuts,
		const FKineticSoftBodyCar& Car,
		UProceduralMeshComponent* BodyMesh)
	{
		if (Cuts.Num() == 0)
		{
			if (Entry.bHasFracturedTopology)
			{
				Entry.bHasFracturedTopology = false;
				Entry.FractureBanks.Reset();
				// Restore indexed front section (SimToUE maps SIM CCW directly to UE front-facing CW)
				TArray<FProcMeshTangent> EmptyTan;
				BodyMesh->CreateMeshSection_LinearColor(
					Entry.FrontSectionIdx, Entry.OutPosUE, Entry.BaseIndices, Entry.OutNormUE, Entry.BaseUVs, Entry.OutColors, EmptyTan, false);
				if (Entry.Material) BodyMesh->SetMaterial(Entry.FrontSectionIdx, Entry.Material);
			}
			return;
		}

		const int32 CornerCount = Entry.BaseIndices.Num();
		const bool bFirstSplit = !Entry.bHasFracturedTopology;
		if (bFirstSplit)
		{
			Entry.bHasFracturedTopology = true;
			Entry.NonIdxPosSim.SetNumUninitialized(CornerCount);
			Entry.NonIdxNormSim.SetNumUninitialized(CornerCount);
			Entry.NonIdxDmg.SetNumUninitialized(CornerCount);
			Entry.NonIdxScrape.SetNumUninitialized(CornerCount);
			Entry.NonIdxFold.SetNumUninitialized(CornerCount);
			Entry.NonIdxUVs.SetNumUninitialized(CornerCount);
			Entry.NonIdxTris.SetNumUninitialized(CornerCount);
			for (int32 I = 0; I < CornerCount; ++I)
			{
				Entry.NonIdxUVs[I] = Entry.BaseUVs[Entry.BaseIndices[I]];
			}
			for (int32 I = 0; I + 2 < CornerCount; I += 3)
			{
				Entry.NonIdxTris[I]     = I;
				Entry.NonIdxTris[I + 1] = I + 1;
				Entry.NonIdxTris[I + 2] = I + 2;
			}
		}

		// Copy live deformed base attributes into independent triangle corners
		for (int32 I = 0; I < CornerCount; ++I)
		{
			const int32 Src = Entry.BaseIndices[I];
			Entry.NonIdxPosSim[I] = Entry.LivePosSim[Src];
			Entry.NonIdxNormSim[I] = Entry.LiveNormSim[Src];
			Entry.NonIdxDmg[I] = Entry.LiveDmg[Src];
			Entry.NonIdxScrape[I] = Entry.LiveScrape[Src];
			Entry.NonIdxFold[I] = Entry.LiveFold[Src];
		}

		// Ensure fracture banks are computed for every new rupture
		while (Entry.FractureBanks.Num() < Cuts.Num())
		{
			const int32 Ci = Entry.FractureBanks.Num();
			TArray<FFractureBankVert> Banks;
			ComputeFractureBanks(Entry, Cuts[Ci], Banks);
			Entry.FractureBanks.Add(MoveTemp(Banks));
		}

		// Open each fracture over 35 ms along the broken beam's live direction + curl outward
		for (int32 Ci = 0; Ci < Cuts.Num(); ++Ci)
		{
			const FPanelFracture& Cut = Cuts[Ci];
			const FSoftNode& A = Car.Nodes[Cut.A];
			const FSoftNode& B = Car.Nodes[Cut.B];
			const double Dx = B.X - A.X, Dy = B.Y - A.Y, Dz = B.Z - A.Z;
			const double Len = FMath::Max(0.01, FMath::Sqrt(Dx * Dx + Dy * Dy + Dz * Dz));
			const double Progress = FMath::Min(1.0, (Car.ElapsedTime - Cut.Time) / 0.035);

			for (const FFractureBankVert& BV : Entry.FractureBanks[Ci])
			{
				const double W = BV.Weight * Progress;
				const double Gap = 0.025 * W / Len;
				const double Curl = 0.022 * W;
				FVector3d& P = Entry.NonIdxPosSim[BV.CornerIndex];
				const FVector3d& Nm = Entry.NonIdxNormSim[BV.CornerIndex];
				P.X += Dx * Gap + Nm.X * Curl;
				P.Y += Dy * Gap + Nm.Y * Curl;
				P.Z += Dz * Gap + Nm.Z * Curl;
				Entry.NonIdxDmg[BV.CornerIndex] = FMath::Max(Entry.NonIdxDmg[BV.CornerIndex], FMath::Abs(W));
			}
		}

		// Upload non-indexed torn mesh to ProceduralMeshComponent
		Entry.OutPosUE.SetNumUninitialized(CornerCount);
		Entry.OutNormUE.SetNumUninitialized(CornerCount);
		Entry.OutColors.SetNumUninitialized(CornerCount);
		for (int32 I = 0; I < CornerCount; ++I)
		{
			Entry.OutPosUE[I] = SimToUE(Entry.NonIdxPosSim[I].X, Entry.NonIdxPosSim[I].Y + Entry.LooseLiftYSim, Entry.NonIdxPosSim[I].Z);
			Entry.OutNormUE[I] = SimDirToUE(Entry.NonIdxNormSim[I].X, Entry.NonIdxNormSim[I].Y, Entry.NonIdxNormSim[I].Z).GetSafeNormal();
			Entry.OutColors[I] = FLinearColor(
				FMath::Clamp(static_cast<float>(Entry.NonIdxDmg[I]), 0.f, 1.f),
				FMath::Clamp(static_cast<float>(Entry.NonIdxScrape[I]), 0.f, 1.f),
				FMath::Clamp(static_cast<float>(Entry.NonIdxFold[I] * 0.5 + 0.5), 0.f, 1.f),
				1.0f);
		}
		TArray<FProcMeshTangent> EmptyTan;
		if (bFirstSplit)
		{
			BodyMesh->CreateMeshSection_LinearColor(
				Entry.FrontSectionIdx, Entry.OutPosUE, Entry.NonIdxTris, Entry.OutNormUE, Entry.NonIdxUVs, Entry.OutColors, EmptyTan, false);
			if (Entry.Material) BodyMesh->SetMaterial(Entry.FrontSectionIdx, Entry.Material);
		}
		else
		{
			BodyMesh->UpdateMeshSection_LinearColor(
				Entry.FrontSectionIdx, Entry.OutPosUE, Entry.OutNormUE, Entry.NonIdxUVs, Entry.OutColors, EmptyTan);
		}
	}

	void UpdatePanelShell(
		FSkinnedBodyEntry& Entry,
		UProceduralMeshComponent* BodyMesh,
		int32& InOutNextSectionIdx,
		UMaterialInterface* InnerPrimerMat,
		UMaterialInterface* CutMetalMat,
		UMaterialInterface* PolymerMat)
	{
		const double Gauge = GetSkinGauge(Entry.PartId);
		if (Gauge <= 0.0) return;

		FPanelShellState& Sh = Entry.Shell;
		const bool bSplit = Entry.bHasFracturedTopology;
		const int32 BankCount = Entry.FractureBanks.Num();

		// Rebuild shell topology on first build or whenever a new fracture splits edges
		if (!Sh.bBuilt || Sh.bBuiltSplit != bSplit || Sh.BuiltBankCount != BankCount)
		{
			Sh.bBuilt = true;
			Sh.bBuiltSplit = bSplit;
			Sh.BuiltBankCount = BankCount;
			Sh.Gauge = Gauge;

			if (Sh.InnerSectionIdx < 0) Sh.InnerSectionIdx = InOutNextSectionIdx++;
			if (Sh.RimSectionIdx < 0) Sh.RimSectionIdx = InOutNextSectionIdx++;

			const TArray<int32>& Ids = Entry.BaseIndices;
			const int32 IdCount = Ids.Num();
			TArray<FString> Signatures;
			Signatures.SetNum(IdCount);
			if (bSplit)
			{
				for (int32 Bi = 0; Bi < BankCount; ++Bi)
				{
					for (const FFractureBankVert& BV : Entry.FractureBanks[Bi])
					{
						Signatures[BV.CornerIndex] += FString::Printf(TEXT("%c%d"), BV.Weight > 0.0 ? TEXT('+') : TEXT('-'), Bi);
					}
				}
			}

			TMap<FString, int32> KeyMap;
			KeyMap.Reserve(IdCount);
			Sh.Sources.Reset();
			TArray<int32> Corners;
			Corners.SetNumUninitialized(IdCount);

			for (int32 J = 0; J < IdCount; ++J)
			{
				const int32 K = Ids[J];
				const FVector3d& RP = Entry.RestPos[K];
				const FString Key = FString::Printf(TEXT("%lld,%lld,%lld:%s"),
					FMath::RoundToInt64(RP.X * 1e5),
					FMath::RoundToInt64(RP.Y * 1e5),
					FMath::RoundToInt64(RP.Z * 1e5),
					*Signatures[J]);
				if (const int32* Found = KeyMap.Find(Key))
				{
					Corners[J] = *Found;
				}
				else
				{
					const int32 NewIdx = Sh.Sources.Add(bSplit ? J : K);
					KeyMap.Add(Key, NewIdx);
					Corners[J] = NewIdx;
				}
			}

			const int64 SCount = Sh.Sources.Num();
			TMap<int64, TPair<int32, int32>> Boundary;
			auto AddEdge = [&](int32 A, int32 B)
			{
				if (A == B) return;
				const int64 EKey = static_cast<int64>(FMath::Min(A, B)) * SCount + static_cast<int64>(FMath::Max(A, B));
				if (Boundary.Contains(EKey)) Boundary.Remove(EKey);
				else Boundary.Add(EKey, TPair<int32, int32>(A, B));
			};

			Sh.InnerIndices.SetNumUninitialized(IdCount);
			for (int32 I = 0; I + 2 < IdCount; I += 3)
			{
				const int32 A = Corners[I], B = Corners[I + 1], C = Corners[I + 2];
				AddEdge(A, B); AddEdge(B, C); AddEdge(C, A);
				// Front mesh uses (A,B,C); inner shell reverses winding -> (A,C,B)!
				Sh.InnerIndices[I]     = A;
				Sh.InnerIndices[I + 1] = C;
				Sh.InnerIndices[I + 2] = B;
			}

			Sh.BoundaryPairs.Reset(Boundary.Num());
			for (const auto& Kv : Boundary) Sh.BoundaryPairs.Add(Kv.Value);

			const int32 RimVertCount = Sh.BoundaryPairs.Num() * 4;
			Sh.RimIndices.Reset(Sh.BoundaryPairs.Num() * 6);
			for (int32 I = 0; I < RimVertCount; I += 4)
			{
				Sh.RimIndices.Add(I);     Sh.RimIndices.Add(I + 2); Sh.RimIndices.Add(I + 1);
				Sh.RimIndices.Add(I + 1); Sh.RimIndices.Add(I + 2); Sh.RimIndices.Add(I + 3);
			}

			Sh.InnerPosUE.SetNumZeroed(Sh.Sources.Num());
			Sh.InnerNormUE.SetNumZeroed(Sh.Sources.Num());
			Sh.InnerUVs.SetNumZeroed(Sh.Sources.Num());
			Sh.InnerColors.Init(FLinearColor(0.22f, 0.18f, 0.17f, 1.f), Sh.Sources.Num());

			Sh.RimPosUE.SetNumZeroed(RimVertCount);
			Sh.RimNormUE.SetNumZeroed(RimVertCount);
			Sh.RimUVs.SetNumZeroed(RimVertCount);
			const bool bBumper = (Entry.PartId == EPartId::FrontBumper || Entry.PartId == EPartId::RearBumper);
			Sh.RimColors.Init(bBumper ? FLinearColor(0.16f, 0.16f, 0.17f, 1.f) : FLinearColor(0.56f, 0.58f, 0.60f, 1.f), RimVertCount);

			TArray<FProcMeshTangent> EmptyTan;
			BodyMesh->CreateMeshSection_LinearColor(Sh.InnerSectionIdx, Sh.InnerPosUE, Sh.InnerIndices, Sh.InnerNormUE, Sh.InnerUVs, Sh.InnerColors, EmptyTan, false);
			BodyMesh->SetMaterial(Sh.InnerSectionIdx, bBumper ? PolymerMat : InnerPrimerMat);

			if (RimVertCount > 0)
			{
				BodyMesh->CreateMeshSection_LinearColor(Sh.RimSectionIdx, Sh.RimPosUE, Sh.RimIndices, Sh.RimNormUE, Sh.RimUVs, Sh.RimColors, EmptyTan, false);
				BodyMesh->SetMaterial(Sh.RimSectionIdx, bBumper ? PolymerMat : CutMetalMat);
			}
		}

		// Update inner sheet and boundary sidewalls from active front positions/normals
		const TArray<FVector3d>& FrontPos = bSplit ? Entry.NonIdxPosSim : Entry.LivePosSim;
		const TArray<FVector3d>& FrontNorm = bSplit ? Entry.NonIdxNormSim : Entry.LiveNormSim;

		for (int32 I = 0; I < Sh.Sources.Num(); ++I)
		{
			const int32 J = Sh.Sources[I];
			const FVector3d& P = FrontPos[J];
			const FVector3d Nm = FrontNorm[J].GetSafeNormal();
			const FVector3d BackP = P - Nm * Sh.Gauge;
			Sh.InnerPosUE[I] = SimToUE(BackP.X, BackP.Y + Entry.LooseLiftYSim, BackP.Z);
			Sh.InnerNormUE[I] = SimDirToUE(-Nm.X, -Nm.Y, -Nm.Z).GetSafeNormal();
		}

		for (int32 I = 0; I < Sh.BoundaryPairs.Num(); ++I)
		{
			const int32 A = Sh.BoundaryPairs[I].Key;
			const int32 B = Sh.BoundaryPairs[I].Value;
			const FVector3d& FPA = FrontPos[Sh.Sources[A]];
			const FVector3d& FPB = FrontPos[Sh.Sources[B]];
			const FVector P0 = SimToUE(FPA.X, FPA.Y + Entry.LooseLiftYSim, FPA.Z);
			const FVector P1 = SimToUE(FPB.X, FPB.Y + Entry.LooseLiftYSim, FPB.Z);
			const FVector P2 = Sh.InnerPosUE[A];
			const FVector P3 = Sh.InnerPosUE[B];
			const FVector EdgeN = FVector::CrossProduct(P2 - P0, P1 - P0).GetSafeNormal();

			Sh.RimPosUE[4 * I + 0] = P0;
			Sh.RimPosUE[4 * I + 1] = P1;
			Sh.RimPosUE[4 * I + 2] = P2;
			Sh.RimPosUE[4 * I + 3] = P3;
			Sh.RimNormUE[4 * I + 0] = EdgeN;
			Sh.RimNormUE[4 * I + 1] = EdgeN;
			Sh.RimNormUE[4 * I + 2] = EdgeN;
			Sh.RimNormUE[4 * I + 3] = EdgeN;
		}

		TArray<FProcMeshTangent> EmptyTan;
		BodyMesh->UpdateMeshSection_LinearColor(Sh.InnerSectionIdx, Sh.InnerPosUE, Sh.InnerNormUE, Sh.InnerUVs, Sh.InnerColors, EmptyTan);
		if (Sh.RimPosUE.Num() > 0)
		{
			BodyMesh->UpdateMeshSection_LinearColor(Sh.RimSectionIdx, Sh.RimPosUE, Sh.RimNormUE, Sh.RimUVs, Sh.RimColors, EmptyTan);
		}
	}

	void SupportLoosePanels(
		TArray<FSkinnedBodyEntry>& Entries,
		const FKineticSoftBodyCar& Car,
		const FKineticPhysicsWorld& World)
	{
		double LiftPerPart[static_cast<int32>(EPartId::Count)] = {};

		for (FSkinnedBodyEntry& E : Entries)
		{
			E.LooseLiftYSim = 0.0;
			if (!E.DetachBind.bValid) continue;
			const int32 Pi = static_cast<int32>(E.PartId);
			if (!Car.Parts[Pi].bDetached) continue;

			const TArray<FVector3d>& Pos = E.bHasFracturedTopology ? E.NonIdxPosSim : E.LivePosSim;
			double Dy = LiftPerPart[Pi];
			for (const FVector3d& P : Pos)
			{
				const double MinY = World.GetGroundHeight(P.X, P.Z) + 0.018;
				if (MinY - P.Y > Dy) Dy = MinY - P.Y;
			}
			LiftPerPart[Pi] = Dy;
		}

		for (FSkinnedBodyEntry& E : Entries)
		{
			const int32 Pi = static_cast<int32>(E.PartId);
			if (Car.Parts[Pi].bDetached && LiftPerPart[Pi] > 0.0)
			{
				E.LooseLiftYSim = LiftPerPart[Pi];
			}
		}
	}
}
