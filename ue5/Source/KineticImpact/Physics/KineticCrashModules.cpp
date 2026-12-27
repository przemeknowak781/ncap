#include "KineticCrashModules.h"

namespace KineticSim
{
	// --- PanelStock ---
	double GetSkinGauge(EPartId Part)
	{
		switch (Part)
		{
		case EPartId::Hood:        return 0.0009;
		case EPartId::DoorFL:      return 0.0008;
		case EPartId::DoorFR:      return 0.0008;
		case EPartId::FrontBumper: return 0.0030;
		case EPartId::RearBumper:  return 0.0030;
		default:                   return 0.0;
		}
	}

	static bool ParsePanelGridCoords(const FName& Id, int32& OutRow, int32& OutCol)
	{
		const FString Str = Id.ToString();
		TArray<FString> Parts;
		Str.ParseIntoArray(Parts, TEXT("_"));
		if (Parts.Num() != 3) return false;
		if (!Parts[1].IsNumeric() || !Parts[2].IsNumeric()) return false;
		OutRow = FCString::Atoi(*Parts[1]);
		OutCol = FCString::Atoi(*Parts[2]);
		return true;
	}

	EPanelAxis DetectPanelAxis(const FSoftNode& A, const FSoftNode& B)
	{
		int32 R0 = 0, C0 = 0, R1 = 0, C1 = 0;
		if (!ParsePanelGridCoords(A.Id, R0, C0) || !ParsePanelGridCoords(B.Id, R1, C1))
		{
			return EPanelAxis::None;
		}
		if (FMath::Abs(R0 - R1) + FMath::Abs(C0 - C1) != 1)
		{
			return EPanelAxis::None;
		}
		return (R0 == R1) ? EPanelAxis::FoldU : EPanelAxis::FoldV;
	}

	void RecordShortening(const FSoftBeam& Beam, FSoftNode& A, FSoftNode& B)
	{
		if (Beam.PanelAxis == EPanelAxis::None || Beam.RestLen >= Beam.OrigLen) return;
		const double Strain = 1.0 - Beam.RestLen / Beam.OrigLen;
		if (Beam.PanelAxis == EPanelAxis::FoldU)
		{
			A.FoldU = FMath::Max(A.FoldU, Strain);
			B.FoldU = FMath::Max(B.FoldU, Strain);
		}
		else
		{
			A.FoldV = FMath::Max(A.FoldV, Strain);
			B.FoldV = FMath::Max(B.FoldV, Strain);
		}
	}

	// --- CrashMechanics ---
	const FCrushStage CRUSH_STAGES[3] = {
		{ 930000.0,  0.021 },
		{ 1625000.0, 0.025 },
		{ 3300000.0, 0.022 }
	};

	void CompressRail(FSoftBeam& Beam, double Distance, FCrashMetrics& Metrics)
	{
		const double Stroke = Beam.OrigLen * (1.0 - Beam.MinLenRatio);
		const double Used = (Beam.OrigLen - Beam.RestLen) / Stroke;
		const double Over = FMath::Max(0.0, Used - 0.55);
		const double Limit = Beam.YieldM * (1.0 + 0.36 * Used + 3.0 * Over * Over);
		const double Elastic = Beam.RestLen - Distance;
		const double Flow = FMath::Min(Stroke * (1.0 - Used), Elastic - Limit);
		if (Flow <= 0.0) return;
		Beam.RestLen -= Flow;
		Beam.DeformRatio = (Beam.OrigLen - Beam.RestLen) / Stroke;
		Metrics.RailWorkJ += Beam.K * Flow * (Elastic - 0.5 * Flow);
	}

	void ApplyJoint(FSoftBeam& Beam, FSoftNode& A, FSoftNode& B, const FCarBasis& Basis, double Dt, bool bDamageEnabled)
	{
		const FVector& L = Basis.Left;
		const FVector& U = Basis.Up;
		const FVector& F = Basis.Forward;
		const double Dx = B.Lx - A.Lx;
		const double Dy = B.Ly - A.Ly;
		const double Dz = B.Lz - A.Lz;
		const double X = L.X * Dx + U.X * Dy + F.X * Dz;
		const double Y = L.Y * Dx + U.Y * Dy + F.Y * Dz;
		const double Z = L.Z * Dx + U.Z * Dy + F.Z * Dz;
		const double Ex = B.X - A.X - X;
		const double Ey = B.Y - A.Y - Y;
		const double Ez = B.Z - A.Z - Z;
		const double Compression = FMath::Min(0.0, (Ex * X + Ey * Y + Ez * Z) / Beam.OrigLen);
		const double Load = FMath::Sqrt(FMath::Max(0.0, Ex * Ex + Ey * Ey + Ez * Ez - Compression * Compression)) / Beam.ReleaseM;
		Beam.Stress = FMath::Min(1.0, Load);

		if (bDamageEnabled)
		{
			Beam.Overload = FMath::Max(0.0, Beam.Overload + Dt * (Load - 1.0));
			if (Load > 1.8 || Beam.Overload > 0.002)
			{
				Beam.bBroken = true;
				return;
			}
		}

		const double Fx = Beam.K * Ex + Beam.D * (B.Vx - A.Vx);
		const double Fy = Beam.K * Ey + Beam.D * (B.Vy - A.Vy);
		const double Fz = Beam.K * Ez + Beam.D * (B.Vz - A.Vz);
		A.Fx += Fx; A.Fy += Fy; A.Fz += Fz;
		B.Fx -= Fx; B.Fy -= Fy; B.Fz -= Fz;
	}

	void BuildPanelPairs(const TArray<FSoftNode>& Nodes, const TArray<FSoftBeam>& Beams, TArray<FPanelContactPair>& OutPairs)
	{
		OutPairs.Reset();
		const int32 NCount = Nodes.Num();
		TMap<int32, int32> Links;
		Links.Reserve(Beams.Num());
		for (int32 I = 0; I < Beams.Num(); ++I)
		{
			const FSoftBeam& B = Beams[I];
			const int32 Key = FMath::Min(B.A, B.B) * NCount + FMath::Max(B.A, B.B);
			Links.Add(Key, I);
		}

		for (int32 Ia = 0; Ia < NCount; ++Ia)
		{
			const FSoftNode& A = Nodes[Ia];
			for (int32 Ib = Ia + 1; Ib < NCount; ++Ib)
			{
				const FSoftNode& B = Nodes[Ib];
				if (A.PartId == B.PartId) continue;
				if ((A.bIsWheel || A.PartId == EPartId::Chassis) && (B.bIsWheel || B.PartId == EPartId::Chassis)) continue;

				const int32* FoundLink = Links.Find(Ia * NCount + Ib);
				const double Dx = A.Lx - B.Lx;
				const double Dy = A.Ly - B.Ly;
				const double Dz = A.Lz - B.Lz;
				const double Rest = FMath::Sqrt(Dx * Dx + Dy * Dy + Dz * Dz);
				const double Radius = FMath::Min(A.Radius + B.Radius, Rest * 0.85);
				const double Mass = 1.0 / (A.InvMass + B.InvMass);
				const double K = FMath::Min(160000.0, 90000.0 * Mass);

				FPanelContactPair Pair;
				Pair.NodeA = Ia;
				Pair.NodeB = Ib;
				Pair.LinkBeamIndex = FoundLink ? *FoundLink : -1;
				Pair.Radius = Radius;
				Pair.K = K;
				Pair.Damping = 1.15 * FMath::Sqrt(K * Mass);
				OutPairs.Add(Pair);
			}
		}
	}

	int32 ResolvePanels(TArray<FSoftNode>& Nodes, const TArray<FSoftBeam>& Beams, const TArray<FPanelContactPair>& Pairs)
	{
		int32 Count = 0;
		for (const FPanelContactPair& P : Pairs)
		{
			if (P.LinkBeamIndex >= 0 && !Beams[P.LinkBeamIndex].bBroken) continue;
			FSoftNode& A = Nodes[P.NodeA];
			FSoftNode& B = Nodes[P.NodeB];
			const double Dz = B.Z - A.Z;
			if (FMath::Abs(Dz) >= P.Radius) continue;
			const double Dx = B.X - A.X;
			const double Dy = B.Y - A.Y;
			const double D2 = Dx * Dx + Dy * Dy + Dz * Dz;
			if (D2 >= P.Radius * P.Radius) continue;

			const double D = FMath::Sqrt(D2);
			const double Nx = D > 0.0 ? Dx / D : 1.0;
			const double Ny = D > 0.0 ? Dy / D : 0.0;
			const double Nz = D > 0.0 ? Dz / D : 0.0;
			const double Vx = B.Vx - A.Vx;
			const double Vy = B.Vy - A.Vy;
			const double Vz = B.Vz - A.Vz;
			const double Vn = Vx * Nx + Vy * Ny + Vz * Nz;
			const double Normal = P.K * (P.Radius - D) - P.Damping * Vn;
			if (Normal <= 0.0) continue;

			const double Tx = Vx - Vn * Nx;
			const double Ty = Vy - Vn * Ny;
			const double Tz = Vz - Vn * Nz;
			const double TangSpeed = FMath::Max(0.001, FMath::Sqrt(Tx * Tx + Ty * Ty + Tz * Tz));
			const double Friction = FMath::Min(P.Damping, 0.32 * Normal / TangSpeed);
			const double Fx = Normal * Nx - Friction * Tx;
			const double Fy = Normal * Ny - Friction * Ty;
			const double Fz = Normal * Nz - Friction * Tz;

			A.Fx -= Fx; A.Fy -= Fy; A.Fz -= Fz;
			B.Fx += Fx; B.Fy += Fy; B.Fz += Fz;
			++Count;
		}
		return Count;
	}

	double Shortening(const FSoftNode& A, const FSoftNode& B, const FVector& Forward)
	{
		return (A.Lz - B.Lz) - ((A.X - B.X) * Forward.X + (A.Y - B.Y) * Forward.Y + (A.Z - B.Z) * Forward.Z);
	}

	// --- WheelDamage ---
	void StrikeWheel(FSoftWheel& W, const FSoftNode& WheelNode, double DeltaV, double Angle)
	{
		if (DeltaV < 0.65) return;
		W.ImpactPulse += DeltaV;
		const double Load = 0.5 * WheelNode.Mass * W.ImpactPulse * W.ImpactPulse;
		const double Dent = ClampD((Load - 520.0) / 5500.0, 0.0, 1.0);
		if (Dent > W.RimDent)
		{
			W.RimDent = Dent;
			W.DentAngle = Angle - W.SpinAngle;
		}
		W.LeakRate = FMath::Max(W.LeakRate, 7.0 * ClampD((Load - 340.0) / 2800.0, 0.0, 1.0));
	}

	void UpdateWheelDamage(FSoftWheel& W, FSoftNode& WheelNode, const TArray<FSoftBeam>& Beams, double Dt)
	{
		W.ImpactPulse *= FMath::Exp(-Dt / 0.012);
		auto Bend = [&Beams](int32 Idx) -> double
		{
			if (Idx < 0) return 0.0;
			const FSoftBeam& B = Beams[Idx];
			return B.bBroken ? 0.34 : (B.OrigLen - B.RestLen) / B.OrigLen;
		};
		const double FrontBend = Bend(W.FrontArmBeamIndex);
		const double RearBend = Bend(W.RearArmBeamIndex);
		const double LatBend = Bend(W.LateralArmBeamIndex);
		const bool bStrutBroken = (W.StrutBeamIndex >= 0) && Beams[W.StrutBeamIndex].bBroken;

		W.Toe = W.Side * ClampD(0.95 * (FrontBend - RearBend), -0.4, 0.4);
		W.CamberBend = W.Side * ClampD(1.4 * LatBend + (bStrutBroken ? 0.24 : 0.0), -0.38, 0.38);
		W.Pressure = FMath::Max(0.0, W.Pressure - W.LeakRate * Dt);
		W.bDeflated = W.Pressure < 0.5;
		W.Radius = WheelNode.Radius = 0.34 - (1.0 - W.Pressure) * 0.061;
	}

	// --- Energy ---
	double StoredBeamEnergy(const FSoftBeam& Beam, double Distance)
	{
		const double X = Distance - Beam.RestLen;
		double Square = X * X;
		if (Beam.bIsStrut)
		{
			if (Distance < Beam.BumpStopLen)
			{
				const double D0 = Beam.BumpStopLen - Beam.RestLen;
				Square += 5.5 * (X * X - D0 * D0);
			}
			if (Distance > Beam.DroopStopLen)
			{
				const double D1 = Beam.DroopStopLen - Beam.RestLen;
				Square += 3.5 * (X * X - D1 * D1);
			}
		}
		return 0.5 * Beam.K * Square;
	}

	double BeamEnergy(const TArray<FSoftNode>& Nodes, const FCarBasis& Basis, const FSoftBeam& Beam)
	{
		const FSoftNode& A = Nodes[Beam.A];
		const FSoftNode& B = Nodes[Beam.B];
		double X = B.X - A.X;
		double Y = B.Y - A.Y;
		double Z = B.Z - A.Z;
		if (Beam.Joint == EJointType::None)
		{
			return StoredBeamEnergy(Beam, FMath::Sqrt(X * X + Y * Y + Z * Z));
		}
		const FVector& L = Basis.Left;
		const FVector& U = Basis.Up;
		const FVector& F = Basis.Forward;
		const double Dx = B.Lx - A.Lx;
		const double Dy = B.Ly - A.Ly;
		const double Dz = B.Lz - A.Lz;
		X -= L.X * Dx + U.X * Dy + F.X * Dz;
		Y -= L.Y * Dx + U.Y * Dy + F.Y * Dz;
		Z -= L.Z * Dx + U.Z * Dy + F.Z * Dz;
		return 0.5 * Beam.K * (X * X + Y * Y + Z * Z);
	}

	static FEnergySnapshot TakeSnapshot(const TArray<FSoftNode>& Nodes, const TArray<FSoftBeam>& Beams, const FCarBasis& Basis)
	{
		FEnergySnapshot Snap;
		for (const FSoftNode& N : Nodes)
		{
			Snap.Motion += KineticEnergy(N);
			Snap.Gravity += GRAVITY * N.Mass * N.Y;
		}
		for (const FSoftBeam& B : Beams)
		{
			if (!B.bBroken) Snap.Elastic += BeamEnergy(Nodes, Basis, B);
		}
		return Snap;
	}

	void FEnergyTracker::Reset(const TArray<FSoftNode>& Nodes, const TArray<FSoftBeam>& Beams, const FCarBasis& Basis)
	{
		Start = TakeSnapshot(Nodes, Beams, Basis);
		Damping = Plastic = Fracture = Contact = 0.0;
		Ground = Limit = Barrier = External = Guards = 0.0;
		SelfProjection = SelfContact = Stroke = Projection = Integration = 0.0;
	}

	FEnergyReport FEnergyTracker::BuildReport(const TArray<FSoftNode>& Nodes, const TArray<FSoftBeam>& Beams, const FCarBasis& Basis, const FCrashMetrics& Metrics) const
	{
		const FEnergySnapshot End = TakeSnapshot(Nodes, Beams, Basis);
		FEnergyReport R;
		R.Initial = Start.Motion;
		R.Remaining = End.Motion;
		R.External = External;
		R.Gravity = End.Gravity - Start.Gravity;
		R.Elastic = End.Elastic - Start.Elastic;
		R.Plastic = Plastic + Metrics.RailWorkJ;
		R.Damping = Damping;
		R.Fracture = Fracture;
		R.Contact = Contact;
		R.Ground = Ground;
		R.Limit = Limit;
		R.Barrier = Barrier;
		R.Guards = Guards;
		R.SelfContact = SelfContact;
		R.SelfProjection = SelfProjection;
		R.Projection = Projection;
		R.Integration = Integration;
		R.Stroke = Stroke;
		R.Residual = R.Initial + R.External - R.Remaining - R.Gravity - R.Elastic - R.Plastic
			- R.Damping - R.Fracture - R.Contact - R.Ground - R.Limit - R.Barrier - R.Guards
			- R.SelfContact - R.SelfProjection - R.Projection - R.Integration;
		return R;
	}

	// --- CrashPulse ---
	void FCrashPulseTracker::Reset()
	{
		bInitialized = false;
		RawSamples.Reset();
	}

	void FCrashPulseTracker::Initialize(const TArray<FSoftNode>& Nodes, const TMap<FName, int32>& NodeMap, const FCarBasis& Basis)
	{
		bInitialized = true;
		AxisX = Basis.Forward.X;
		AxisY = Basis.Forward.Y;
		AxisZ = Basis.Forward.Z;
		const FName Ids[4] = { TEXT("c0_bl"), TEXT("c0_br"), TEXT("c1_bl"), TEXT("c1_br") };
		LastSpeed = 0.0;
		for (int32 I = 0; I < 4; ++I)
		{
			const int32* Found = NodeMap.Find(Ids[I]);
			FloorNodeIndices[I] = Found ? *Found : 0;
			const FSoftNode& N = Nodes[FloorNodeIndices[I]];
			LastSpeed += 0.25 * (N.PreX * AxisX + N.PreY * AxisY + N.PreZ * AxisZ);
		}
		RawSamples.Reset(240);
	}

	void FCrashPulseTracker::Sample(const TArray<FSoftNode>& Nodes)
	{
		if (!bInitialized || RawSamples.Num() >= 240) return;
		double Speed = 0.0;
		for (int32 I = 0; I < 4; ++I)
		{
			const FSoftNode& N = Nodes[FloorNodeIndices[I]];
			Speed += 0.25 * (N.Vx * AxisX + N.Vy * AxisY + N.Vz * AxisZ);
		}
		RawSamples.Add((LastSpeed - Speed) * 960.0 / GRAVITY);
		LastSpeed = Speed;
	}

	static void ButterworthFilterInPlace(TArray<double>& Data)
	{
		constexpr double Hz = 960.0;
		const double Cutoff = FMath::Tan(UE_DOUBLE_PI * 100.0 / Hz) / FMath::Pow(UE_DOUBLE_SQRT_2 - 1.0, 0.25);
		const double Den = 1.0 + UE_DOUBLE_SQRT_2 * Cutoff + Cutoff * Cutoff;
		const double B = (Cutoff * Cutoff) / Den;
		const double A1 = 2.0 * (Cutoff * Cutoff - 1.0) / Den;
		const double A2 = (1.0 - UE_DOUBLE_SQRT_2 * Cutoff + Cutoff * Cutoff) / Den;

		if (Data.Num() == 0) return;
		double X1 = Data[0], X2 = X1, Y1 = X1, Y2 = X1;
		for (int32 I = 0; I < Data.Num(); ++I)
		{
			const double X = Data[I];
			const double Y = B * (X + 2.0 * X1 + X2) - A1 * Y1 - A2 * Y2;
			X2 = X1; X1 = X;
			Y2 = Y1; Y1 = Y;
			Data[I] = Y;
		}
	}

	FCrashPulseReport FCrashPulseTracker::BuildReport() const
	{
		FCrashPulseReport Rep;
		if (!bInitialized || RawSamples.Num() == 0) return Rep;

		TArray<double> Padded;
		Padded.SetNumZeroed(32 + RawSamples.Num());
		for (int32 I = 0; I < RawSamples.Num(); ++I) Padded[32 + I] = RawSamples[I];

		ButterworthFilterInPlace(Padded);
		Algo::Reverse(Padded);
		ButterworthFilterInPlace(Padded);
		Algo::Reverse(Padded);

		const int32 Count = FMath::Min(193, Padded.Num() - 32);
		Rep.G.SetNumUninitialized(Count);
		int32 PeakIdx = 0;
		double Delta = 0.0;
		double DeltaMax = 0.0;
		for (int32 I = 0; I < Count; ++I)
		{
			const double Val = Padded[32 + I];
			Rep.G[I] = Val;
			if (Val > Rep.G[PeakIdx]) PeakIdx = I;
			Delta += Val * GRAVITY / 960.0 * 3.6;
			DeltaMax = FMath::Max(DeltaMax, Delta);
		}
		Rep.bValid = true;
		Rep.PeakG = Rep.G[PeakIdx];
		Rep.PeakMs = 1000.0 * static_cast<double>(PeakIdx) / 960.0;
		Rep.DeltaKmh = DeltaMax;
		return Rep;
	}

	// --- SelfContact ---
	static double ClosestSegments(const FSoftNode& A, const FSoftNode& B, const FSoftNode& C, const FSoftNode& D, FClosestHit& Out)
	{
		const double X = B.X - A.X, Y = B.Y - A.Y, Z = B.Z - A.Z;
		const double U = D.X - C.X, V = D.Y - C.Y, W = D.Z - C.Z;
		const double Rx = A.X - C.X, Ry = A.Y - C.Y, Rz = A.Z - C.Z;
		const double AA = X * X + Y * Y + Z * Z;
		const double BB = U * U + V * V + W * W;
		const double AB = X * U + Y * V + Z * W;
		const double AR = X * Rx + Y * Ry + Z * Rz;
		const double BR = U * Rx + V * Ry + W * Rz;
		const double Det = AA * BB - AB * AB;
		double S = Det > 1e-14 ? ClampD((AB * BR - BB * AR) / Det, 0.0, 1.0) : 0.0;
		double T = BB > 1e-14 ? (AB * S + BR) / BB : 0.0;
		if (T <= 0.0 || T >= 1.0)
		{
			T = ClampD(T, 0.0, 1.0);
			S = AA > 1e-14 ? ClampD((AB * T - AR) / AA, 0.0, 1.0) : 0.0;
		}
		Out.S = S;
		Out.T = T;
		Out.X = Rx + S * X - T * U;
		Out.Y = Ry + S * Y - T * V;
		Out.Z = Rz + S * Z - T * W;
		return Out.X * Out.X + Out.Y * Out.Y + Out.Z * Out.Z;
	}

	static FName EdgeKind(const FSoftNode& A, const FSoftNode& B)
	{
		if (A.PartId != EPartId::Chassis)
		{
			if (DetectPanelAxis(A, B) != EPanelAxis::None)
			{
				return FName(*FString::Printf(TEXT("part_%d"), static_cast<int32>(A.PartId)));
			}
			return NAME_None;
		}
		TArray<FString> PA, PB;
		A.Id.ToString().ParseIntoArray(PA, TEXT("_"));
		B.Id.ToString().ParseIntoArray(PB, TEXT("_"));
		if (PA.Num() < 2 || PB.Num() < 2) return NAME_None;
		const FString& Slice = PA[0];
		if (Slice != PB[0]) return NAME_None;
		if (Slice != TEXT("f0") && Slice != TEXT("f05") && Slice != TEXT("f1") && Slice != TEXT("c0")) return NAME_None;
		const FString& I = PA[1];
		const FString& J = PB[1];
		if (I == TEXT("web") || J == TEXT("web") || I.Len() < 2 || J.Len() < 2) return NAME_None;
		if (I[0] == TEXT('r') || J[0] == TEXT('r')) return NAME_None;
		if (I[1] == J[1] || (I[0] == J[0] && (I[1] == TEXT('m') || J[1] == TEXT('m'))))
		{
			return FName(*Slice);
		}
		return NAME_None;
	}

	void FSelfContactSolver::Build(const TArray<FSoftNode>& Nodes, const TArray<FSoftBeam>& Beams, const TMap<FName, int32>& NodeMap)
	{
		Edges.Reset();
		Pairs.Reset();
		Active.Reset();
		Bends.Reset();
		FClosestHit Hit;

		for (int32 Bi = 0; Bi < Beams.Num(); ++Bi)
		{
			const FSoftBeam& Beam = Beams[Bi];
			if (Beam.Type != EBeamType::Crumple && Beam.Type != EBeamType::Cabin && Beam.Type != EBeamType::Panel) continue;
			const FSoftNode& A = Nodes[Beam.A];
			const FSoftNode& B = Nodes[Beam.B];
			const FName Kind = EdgeKind(A, B);
			if (Kind.IsNone()) continue;

			const bool bPanel = (Beam.Type == EBeamType::Panel);
			const double Radius = bPanel ? (0.028 + 0.5 * GetSkinGauge(A.PartId)) : 0.048;

			const int32 NewEdgeIdx = Edges.Num();
			for (int32 Oi = 0; Oi < Edges.Num(); ++Oi)
			{
				const FContactEdge& Other = Edges[Oi];
				if (Beam.A == Other.NodeA || Beam.A == Other.NodeB || Beam.B == Other.NodeA || Beam.B == Other.NodeB) continue;
				if (!bPanel && Kind == Other.Kind) continue;

				const double Gap = FMath::Sqrt(ClosestSegments(A, B, Nodes[Other.NodeA], Nodes[Other.NodeB], Hit));
				const double Clearance = FMath::Min(Radius + Other.Radius, Gap * 0.8);
				if (Clearance < 0.005) continue;

				FEdgePair Pair;
				Pair.EdgeA = NewEdgeIdx;
				Pair.EdgeB = Oi;
				Pair.Clearance = Clearance;
				Pair.bSkin = bPanel || Other.bPanel;
				Pairs.Add(Pair);
			}

			FContactEdge Edge;
			Edge.NodeA = Beam.A;
			Edge.NodeB = Beam.B;
			Edge.BeamIndex = Bi;
			Edge.Kind = Kind;
			Edge.bPanel = bPanel;
			Edge.Radius = Radius;
			Edges.Add(Edge);
		}

		// Build rail bend chains
		const TCHAR* Sides[6] = { TEXT("bl"), TEXT("bm"), TEXT("br"), TEXT("tl"), TEXT("tm"), TEXT("tr") };
		const TCHAR* Slices[5] = { TEXT("f0"), TEXT("f05"), TEXT("f1"), TEXT("c0"), TEXT("c1") };
		auto FindBeam = [&Beams](int32 U, int32 V) -> int32
		{
			for (int32 I = 0; I < Beams.Num(); ++I)
			{
				if ((Beams[I].A == U && Beams[I].B == V) || (Beams[I].A == V && Beams[I].B == U)) return I;
			}
			return -1;
		};

		for (int32 Si = 0; Si < 6; ++Si)
		{
			int32 Chain[5] = { -1, -1, -1, -1, -1 };
			for (int32 K = 0; K < 5; ++K)
			{
				FString SideStr = Sides[Si];
				if (K >= 3) SideStr.ReplaceInline(TEXT("t"), TEXT("m"));
				const FName NodeName(*FString::Printf(TEXT("%s_%s"), Slices[K], *SideStr));
				if (const int32* Found = NodeMap.Find(NodeName)) Chain[K] = *Found;
			}
			for (int32 I = 0; I < 3; ++I)
			{
				const int32 A = Chain[I], B = Chain[I + 1], C = Chain[I + 2];
				if (A < 0 || B < 0 || C < 0) continue;
				const int32 First = FindBeam(A, B);
				const int32 Second = FindBeam(B, C);
				if (First >= 0 && Second >= 0)
				{
					FRailBendJoint J;
					J.A = A; J.B = B; J.C = C;
					J.FirstBeam = First;
					J.SecondBeam = Second;
					Bends.Add(J);
				}
			}
		}
	}

	static FORCEINLINE void ApplyImpulse(FSoftNode& P, double X, double Y, double Z, double K)
	{
		const double Scale = K * P.InvMass;
		P.Vx += X * Scale;
		P.Vy += Y * Scale;
		P.Vz += Z * Scale;
	}

	void FSelfContactSolver::ResolveEdges(TArray<FSoftNode>& Nodes, const TArray<FSoftBeam>& Beams, double Dt, FCrashMetrics& Metrics)
	{
		for (FContactEdge& E : Edges)
		{
			const FSoftNode& A = Nodes[E.NodeA];
			const FSoftNode& B = Nodes[E.NodeB];
			const double R = E.Radius + 0.02;
			E.X0 = FMath::Min(A.X, B.X) - R; E.X1 = FMath::Max(A.X, B.X) + R;
			E.Y0 = FMath::Min(A.Y, B.Y) - R; E.Y1 = FMath::Max(A.Y, B.Y) + R;
			E.Z0 = FMath::Min(A.Z, B.Z) - R; E.Z1 = FMath::Max(A.Z, B.Z) + R;
		}

		int32 Count = 0;
		Active.Reset();
		FClosestHit Hit;

		for (const FEdgePair& Pair : Pairs)
		{
			const FContactEdge& E = Edges[Pair.EdgeA];
			const FContactEdge& F = Edges[Pair.EdgeB];
			if (E.Z0 > F.Z1 || E.Z1 < F.Z0 || E.X0 > F.X1 || E.X1 < F.X0 || E.Y0 > F.Y1 || E.Y1 < F.Y0) continue;
			if (Beams[E.BeamIndex].bBroken || Beams[F.BeamIndex].bBroken) continue;

			const FSoftNode& A = Nodes[E.NodeA];
			const FSoftNode& B = Nodes[E.NodeB];
			const FSoftNode& C = Nodes[F.NodeA];
			const FSoftNode& D = Nodes[F.NodeB];
			const double Squared = ClosestSegments(A, B, C, D, Hit);
			const double MaxDist = Pair.Clearance + 0.04;
			if (Squared > MaxDist * MaxDist) continue;

			const double S = Hit.S, T = Hit.T, P = 1.0 - S, Q = 1.0 - T;
			const double Dist = FMath::Sqrt(Squared);
			double X = Hit.X, Y = Hit.Y, Z = Hit.Z;
			if (Dist < 1e-9)
			{
				X = P * A.Lx + S * B.Lx - Q * C.Lx - T * D.Lx;
				Y = P * A.Ly + S * B.Ly - Q * C.Ly - T * D.Ly;
				Z = P * A.Lz + S * B.Lz - Q * C.Lz - T * D.Lz;
			}
			const double Length = Dist >= 1e-9 ? Dist : FMath::Max(1e-9, FMath::Sqrt(X * X + Y * Y + Z * Z));
			const double Depth = Pair.Clearance - Dist;

			FActiveEdgeConstraint Con;
			Con.A = E.NodeA; Con.B = E.NodeB; Con.C = F.NodeA; Con.D = F.NodeB;
			Con.Clearance = Pair.Clearance;
			Con.X = X / Length; Con.Y = Y / Length; Con.Z = Z / Length;
			Con.S = S; Con.T = T;
			Con.Mass = 1.0 / (P * P * A.InvMass + S * S * B.InvMass + Q * Q * C.InvMass + T * T * D.InvMass);
			Con.Target = Depth < 0.0 ? Depth / Dt : FMath::Min(7.0, 0.45 * Depth / Dt);
			Active.Add(Con);

			if (Depth >= 0.0) ++Count;
			Metrics.MaxPenetrationM = FMath::Max(Metrics.MaxPenetrationM, Depth);
			if (Pair.bSkin) Metrics.SkinPenetrationM = FMath::Max(Metrics.SkinPenetrationM, Depth);
		}

		ActiveBendIndices.Reset();
		for (int32 Bi = 0; Bi < Bends.Num(); ++Bi)
		{
			FRailBendJoint& J = Bends[Bi];
			if (Beams[J.FirstBeam].bBroken || Beams[J.SecondBeam].bBroken) continue;
			const FSoftNode& A = Nodes[J.A];
			const FSoftNode& B = Nodes[J.B];
			const FSoftNode& C = Nodes[J.C];
			const double X = A.X - B.X, Y = A.Y - B.Y, Z = A.Z - B.Z;
			const double U = B.X - C.X, V = B.Y - C.Y, W = B.Z - C.Z;
			const double Len = FMath::Sqrt(X * X + Y * Y + Z * Z);
			const double Base = FMath::Sqrt(U * U + V * V + W * W);
			if (Len < 1e-6 || Base < 1e-6) continue;
			const double Dot = (X * U + Y * V + Z * W) / (Len * Base);
			constexpr double Limit = 0.78;
			if (Dot > Limit + 0.2) continue;

			J.Ax = (U / Base - Dot * X / Len) / Len;
			J.Ay = (V / Base - Dot * Y / Len) / Len;
			J.Az = (W / Base - Dot * Z / Len) / Len;
			J.Cx = (Dot * U / Base - X / Len) / Base;
			J.Cy = (Dot * V / Base - Y / Len) / Base;
			J.Cz = (Dot * W / Base - Z / Len) / Base;
			J.Bx = -J.Ax - J.Cx;
			J.By = -J.Ay - J.Cy;
			J.Bz = -J.Az - J.Cz;
			J.Inv = (J.Ax * J.Ax + J.Ay * J.Ay + J.Az * J.Az) * A.InvMass
				+ (J.Bx * J.Bx + J.By * J.By + J.Bz * J.Bz) * B.InvMass
				+ (J.Cx * J.Cx + J.Cy * J.Cy + J.Cz * J.Cz) * C.InvMass;
			if (J.Inv < 1e-10) continue;
			J.Target = Dot > Limit ? (Limit - Dot) / Dt : FMath::Min(3.0, 0.2 * (Limit - Dot) / Dt);
			ActiveBendIndices.Add(Bi);
		}

		SupportNodeIndices.Reset();
		for (int32 Ni = 0; Ni < Nodes.Num(); ++Ni)
		{
			if (Nodes[Ni].Support != nullptr || Nodes[Ni].bCompacted) SupportNodeIndices.Add(Ni);
		}

		for (int32 Pass = 0; Pass < 14; ++Pass)
		{
			for (int32 Bi : ActiveBendIndices)
			{
				const FRailBendJoint& J = Bends[Bi];
				FSoftNode& A = Nodes[J.A];
				FSoftNode& B = Nodes[J.B];
				FSoftNode& C = Nodes[J.C];
				const double Rate = J.Ax * A.Vx + J.Ay * A.Vy + J.Az * A.Vz
					+ J.Bx * B.Vx + J.By * B.Vy + J.Bz * B.Vz
					+ J.Cx * C.Vx + J.Cy * C.Vy + J.Cz * C.Vz;
				if (Rate >= J.Target) continue;
				const double Imp = (J.Target - Rate) / J.Inv;
				ApplyImpulse(A, J.Ax, J.Ay, J.Az, Imp);
				ApplyImpulse(B, J.Bx, J.By, J.Bz, Imp);
				ApplyImpulse(C, J.Cx, J.Cy, J.Cz, Imp);
			}

			const int32 NumActive = Active.Num();
			for (int32 I = 0; I < NumActive; ++I)
			{
				const FActiveEdgeConstraint& H = Active[(Pass & 1) ? (NumActive - I - 1) : I];
				FSoftNode& A = Nodes[H.A];
				FSoftNode& B = Nodes[H.B];
				FSoftNode& C = Nodes[H.C];
				FSoftNode& D = Nodes[H.D];
				const double P = 1.0 - H.S, Q = 1.0 - H.T;
				const double Vx = P * A.Vx + H.S * B.Vx - Q * C.Vx - H.T * D.Vx;
				const double Vy = P * A.Vy + H.S * B.Vy - Q * C.Vy - H.T * D.Vy;
				const double Vz = P * A.Vz + H.S * B.Vz - Q * C.Vz - H.T * D.Vz;
				const double Vn = H.X * Vx + H.Y * Vy + H.Z * Vz;
				if (Vn >= H.Target) continue;
				const double Normal = (H.Target - Vn) * H.Mass;
				const double Tx = Vx - H.X * Vn;
				const double Ty = Vy - H.Y * Vn;
				const double Tz = Vz - H.Z * Vn;
				const double Slip = FMath::Sqrt(Tx * Tx + Ty * Ty + Tz * Tz);
				const double Drag = FMath::Min(H.Mass, 0.22 * Normal / FMath::Max(1e-8, Slip));
				const double Ix = H.X * Normal - Tx * Drag;
				const double Iy = H.Y * Normal - Ty * Drag;
				const double Iz = H.Z * Normal - Tz * Drag;
				ApplyImpulse(A, Ix, Iy, Iz, P);
				ApplyImpulse(B, Ix, Iy, Iz, H.S);
				ApplyImpulse(C, Ix, Iy, Iz, -Q);
				ApplyImpulse(D, Ix, Iy, Iz, -H.T);
			}

			for (int32 Ni : SupportNodeIndices)
			{
				FSoftNode& N = Nodes[Ni];
				if (N.Vz > 0.0)
				{
					N.WallDelta -= N.Vz;
					N.Vz = 0.0;
				}
			}
		}

		Metrics.SelfContacts = FMath::Max(Metrics.SelfContacts, Count);
	}

	static FORCEINLINE void MoveProjectedNode(FSoftNode& N, double X, double Y, double Z, double Scale, FEnergyTracker& Energy)
	{
		const double W = Scale * N.InvMass;
		const double Dx = W * X;
		const double Dy = N.bGroundContact ? FMath::Max(0.0, W * Y) : W * Y;
		const double Dz = N.bBlockedFront ? FMath::Min(0.0, W * Z) : W * Z;
		N.X += Dx; N.Y += Dy; N.Z += Dz;
		Energy.SelfProjection += Dx * (N.BaseX - N.DragX - N.DampX)
			+ Dy * (N.BaseY - N.DampY)
			+ Dz * (N.BaseZ - N.DragZ - N.DampZ);
	}

	static FORCEINLINE double NodeMobility(const FSoftNode& N, double W, double X, double Y, double Z)
	{
		const double AvailY = (N.bGroundContact && Y * W < 0.0) ? 0.0 : Y * Y;
		const double AvailZ = (N.bBlockedFront && Z * W > 0.0) ? 0.0 : Z * Z;
		return W * W * N.InvMass * (X * X + AvailY + AvailZ);
	}

	void FSelfContactSolver::CorrectEdges(TArray<FSoftNode>& Nodes, FEnergyTracker& Energy)
	{
		FClosestHit Hit;
		const int32 NumActive = Active.Num();
		for (int32 Pass = 0; Pass < 20; ++Pass)
		{
			int32 Moves = 0;
			for (int32 I = 0; I < NumActive; ++I)
			{
				const FActiveEdgeConstraint& H = Active[(Pass & 1) ? (NumActive - 1 - I) : I];
				FSoftNode& A = Nodes[H.A];
				FSoftNode& B = Nodes[H.B];
				FSoftNode& C = Nodes[H.C];
				FSoftNode& D = Nodes[H.D];
				const double Squared = ClosestSegments(A, B, C, D, Hit);
				const double Tol = H.Clearance - 0.0005;
				if (Squared >= Tol * Tol || Squared < 1e-14) continue;

				const double Dist = FMath::Sqrt(Squared);
				const double P = 1.0 - Hit.S, Q = 1.0 - Hit.T;
				const double Inv = NodeMobility(A, P, Hit.X, Hit.Y, Hit.Z)
					+ NodeMobility(B, Hit.S, Hit.X, Hit.Y, Hit.Z)
					+ NodeMobility(C, -Q, Hit.X, Hit.Y, Hit.Z)
					+ NodeMobility(D, -Hit.T, Hit.X, Hit.Y, Hit.Z);
				if (Inv < 1e-12) continue;

				const double MaxWeight = FMath::Max(FMath::Max(P * A.InvMass, Hit.S * B.InvMass), FMath::Max(Q * C.InvMass, Hit.T * D.InvMass));
				const double R = FMath::Min(Dist * (H.Clearance - Dist) / Inv, 0.008 / (Dist * MaxWeight));
				MoveProjectedNode(A, Hit.X, Hit.Y, Hit.Z, R * P, Energy);
				MoveProjectedNode(B, Hit.X, Hit.Y, Hit.Z, R * Hit.S, Energy);
				MoveProjectedNode(C, Hit.X, Hit.Y, Hit.Z, -R * Q, Energy);
				MoveProjectedNode(D, Hit.X, Hit.Y, Hit.Z, -R * Hit.T, Energy);
				++Moves;
			}
			if (Moves == 0) break;
		}
	}
}
