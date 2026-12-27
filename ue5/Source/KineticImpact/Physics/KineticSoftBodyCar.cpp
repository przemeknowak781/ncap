#include "KineticSoftBodyCar.h"

namespace KineticSim
{
	FKineticSoftBodyCar::FKineticSoftBodyCar()
	{
		Reset(FVector(0.0, 0.03, 0.0), 0.0);
	}

	const FSoftNode* FKineticSoftBodyCar::FindNode(FName Id) const
	{
		if (const int32* Idx = NodeMap.Find(Id)) return &Nodes[*Idx];
		return nullptr;
	}

	FSoftNode* FKineticSoftBodyCar::FindNodeMutable(FName Id)
	{
		if (const int32* Idx = NodeMap.Find(Id)) return &Nodes[*Idx];
		return nullptr;
	}

	void FKineticSoftBodyCar::Reset(const FVector& Pos, double Yaw)
	{
		SpawnPos = Pos;
		SpawnYaw = Yaw;

		Nodes.Reset(128);
		NodeMap.Reset();
		Beams.Reset(600);
		BeamPairSet.Reset();
		Wheels.Reset(4);

		auto InitPart = [this](EPartId Id, const TCHAR* Label)
		{
			FSoftPart& P = Parts[static_cast<int32>(Id)];
			P.Label = Label;
			P.MountBeamIndices.Reset();
			P.NodeIndices.Reset();
			P.Fractures.Reset();
			P.bDetached = false;
			P.Damage = 0.0;
		};
		InitPart(EPartId::Chassis,     TEXT("Karoseria"));
		InitPart(EPartId::FrontBumper, TEXT("Zderzak przedni M"));
		InitPart(EPartId::Hood,        TEXT("Maska silnika"));
		InitPart(EPartId::DoorFL,      TEXT("Drzwi przednie L"));
		InitPart(EPartId::DoorFR,      TEXT("Drzwi przednie P"));
		InitPart(EPartId::RearBumper,  TEXT("Zderzak tylny M"));
		InitPart(EPartId::WheelFL,     TEXT("Kolo przednie L"));
		InitPart(EPartId::WheelFR,     TEXT("Kolo przednie P"));
		InitPart(EPartId::WheelRL,     TEXT("Kolo tylne L"));
		InitPart(EPartId::WheelRR,     TEXT("Kolo tylne P"));

		Throttle = 0.0;
		Brake = 0.0;
		SteerInput = 0.0;
		SteerAngle = 0.0;
		bHandbrake = false;
		bHasCruiseTarget = false;
		CruiseTargetSpeed = 0.0;

		SpeedMs = 0.0;
		SpeedKmh = 0.0;
		Rpm = 850.0;
		Gear = TEXT("N");
		RollDeg = 0.0;
		PitchDeg = 0.0;
		LiveG = 0.0;
		LatG = 0.0;
		LongG = 0.0;
		PeakG = 0.0;
		PrevCabinVel = FVector::ZeroVector;
		FilteredAccel = FVector::ZeroVector;

		bWindshieldShattered = false;
		WindshieldImpactLocal = FVector(0.25, 0.92, 0.85);
		bRearGlassShattered = false;
		bSideGlassLeftShattered = false;
		bSideGlassRightShattered = false;
		bAirbagsDeployed = false;
		AirbagDeployTime = -1.0;
		bRadiatorDamaged = false;
		bEngineAlive = true;
		bHeadlightLeftBroken = false;
		bHeadlightRightBroken = false;
		bAquaplaningActive = false;
		bAbsActive = false;
		bEspActive = false;

		CurrentSurface = FSurfaceInfo();
		ImpactEvents.Reset();
		bMajorCrashDetected = false;
		MajorCrashSpeedKmh = 0.0;
		MajorCrashTime = 0.0;
		ElapsedTime = 0.0;
		BrakingMeasure = FBrakingMeasure();

		BuildTopology();
		SelfContact.Build(Nodes, Beams, NodeMap);
		BuildPanelPairs(Nodes, Beams, ContactPairs);

		PendingTime = 0.0;
		FirstContact = FFirstContact();
		Pulse.Reset();
		bEnergyInitialized = false;

		CrashMetrics = FCrashMetrics();
		CrashMetrics.PeakSectionsM.SetNumZeroed(3);
		UpdateBasis(0.016);
	}

	int32 FKineticSoftBodyCar::AddNode(FName Id, double Lx, double Ly, double Lz, double Mass, const FNodeOpts& Opts)
	{
		const double CosY = FMath::Cos(SpawnYaw);
		const double SinY = FMath::Sin(SpawnYaw);
		const double Wx = SpawnPos.X + Lx * CosY + Lz * SinY;
		const double Wy = SpawnPos.Y + Ly;
		const double Wz = SpawnPos.Z - Lx * SinY + Lz * CosY;

		FSoftNode Node;
		Node.Index = Nodes.Num();
		Node.Id = Id;
		Node.X = Wx; Node.Y = Wy; Node.Z = Wz;
		Node.Lx = Lx; Node.Ly = Ly; Node.Lz = Lz;
		Node.Mass = Mass;
		Node.InvMass = 1.0 / Mass;
		Node.Radius = Opts.Radius;
		Node.PartId = Opts.PartId;
		Node.Zone = Opts.Zone;
		Node.bIsWheel = Opts.bIsWheel;
		Node.WheelIndex = Opts.WheelIndex;

		Nodes.Add(Node);
		NodeMap.Add(Id, Node.Index);
		Parts[static_cast<int32>(Node.PartId)].NodeIndices.Add(Node.Index);
		return Node.Index;
	}

	int32 FKineticSoftBodyCar::AddBeam(FName IdA, FName IdB, const FBeamCfg& Cfg)
	{
		const int32* PtrA = NodeMap.Find(IdA);
		const int32* PtrB = NodeMap.Find(IdB);
		if (!PtrA || !PtrB) return -1;

		const int32 Ia = *PtrA;
		const int32 Ib = *PtrB;
		const uint64 Key = (static_cast<uint64>(FMath::Min(Ia, Ib)) << 32) | static_cast<uint64>(FMath::Max(Ia, Ib));
		if (!Cfg.bIsStrut && BeamPairSet.Contains(Key)) return -1;
		BeamPairSet.Add(Key);

		const FSoftNode& A = Nodes[Ia];
		const FSoftNode& B = Nodes[Ib];
		const double Dx = B.X - A.X;
		const double Dy = B.Y - A.Y;
		const double Dz = B.Z - A.Z;
		const double Dist = FMath::Sqrt(Dx * Dx + Dy * Dy + Dz * Dz);
		if (Dist < 1e-4) return -1;

		const double MEff = (A.Mass * B.Mass) / (A.Mass + B.Mass);
		const double KMax = (0.19 * MEff) / (SUBSTEP_DT * SUBSTEP_DT);
		const double K = FMath::Min(Cfg.K, KMax);
		const double DCrit = 2.0 * FMath::Sqrt(K * MEff);
		const double DDefault = DCrit * Cfg.Zeta;
		const double D = FMath::Min(Cfg.D >= 0.0 ? Cfg.D : DDefault, DCrit * 0.65);
		const double RL = Cfg.RestLen >= 0.0 ? Cfg.RestLen : Dist;

		FSoftBeam Bm;
		Bm.A = Ia;
		Bm.B = Ib;
		Bm.OrigLen = RL;
		Bm.RestLen = RL;
		Bm.K = K;
		Bm.D = D;
		Bm.PanelAxis = (Cfg.Type == EBeamType::Panel) ? DetectPanelAxis(A, B) : EPanelAxis::None;
		Bm.Type = Cfg.Type;
		Bm.Zone = Cfg.Zone;
		Bm.DeformThreshold = Cfg.DeformThreshold;
		Bm.PlasticRate = Cfg.PlasticRate;
		Bm.MinLenRatio = Cfg.MinLenRatio;
		Bm.MaxLenRatio = Cfg.MaxLenRatio;
		Bm.BreakThreshold = Cfg.BreakThreshold;
		Bm.Joint = Cfg.Joint;
		Bm.ReleaseM = Cfg.ReleaseM;
		Bm.YieldM = Cfg.YieldM;
		Bm.PartMount = Cfg.PartMount;
		Bm.bIsStrut = Cfg.bIsStrut;
		Bm.BumpStopLen = Cfg.BumpStopLen;
		Bm.DroopStopLen = Cfg.DroopStopLen;

		const int32 BeamIdx = Beams.Add(Bm);
		if (Bm.PartMount != EPartId::Chassis)
		{
			Parts[static_cast<int32>(Bm.PartMount)].MountBeamIndices.Add(BeamIdx);
		}
		return BeamIdx;
	}

	void FKineticSoftBodyCar::LinkWideSlice(const FName S[6], const FBeamCfg& Cfg)
	{
		AddBeam(S[0], S[1], Cfg); AddBeam(S[3], S[4], Cfg);
		AddBeam(S[0], S[3], Cfg); AddBeam(S[1], S[4], Cfg);
		AddBeam(S[0], S[4], Cfg); AddBeam(S[1], S[3], Cfg);
		AddBeam(S[1], S[2], Cfg); AddBeam(S[4], S[5], Cfg);
		AddBeam(S[2], S[5], Cfg);
		AddBeam(S[1], S[5], Cfg); AddBeam(S[2], S[4], Cfg);

		FBeamCfg SpanCfg = Cfg;
		SpanCfg.K = Cfg.K * 0.45;
		AddBeam(S[0], S[2], SpanCfg);
		AddBeam(S[3], S[5], SpanCfg);
	}

	void FKineticSoftBodyCar::LinkWideSlicePair(const FName SA[6], const FName SB[6], const FBeamCfg& Cfg, const FCrushStage* RailStage)
	{
		FBeamCfg LongCfg = Cfg;
		if (RailStage)
		{
			LongCfg.K = RailStage->K;
			LongCfg.YieldM = RailStage->YieldM;
		}
		for (int32 I = 0; I < 6; ++I)
		{
			AddBeam(SA[I], SB[I], LongCfg);
		}
		const int32 Quads[2][4] = { { 0, 1, 3, 4 }, { 1, 2, 4, 5 } };
		for (int32 Q = 0; Q < 2; ++Q)
		{
			const int32 C0 = Quads[Q][0], C1 = Quads[Q][1], C2 = Quads[Q][2], C3 = Quads[Q][3];
			AddBeam(SA[C0], SB[C2], Cfg);
			AddBeam(SA[C2], SB[C0], Cfg);
			AddBeam(SA[C1], SB[C3], Cfg);
			AddBeam(SA[C3], SB[C1], Cfg);
			AddBeam(SA[C0], SB[C1], Cfg);
			AddBeam(SA[C1], SB[C0], Cfg);
			AddBeam(SA[C2], SB[C3], Cfg);
			AddBeam(SA[C3], SB[C2], Cfg);
			AddBeam(SA[C0], SB[C3], Cfg);
			AddBeam(SA[C1], SB[C2], Cfg);
		}
	}

	void FKineticSoftBodyCar::LinkPanelGrid(const TArray<TArray<FName>>& GridIds, const FBeamCfg& Cfg)
	{
		const int32 Rows = GridIds.Num();
		const int32 Cols = GridIds[0].Num();
		FBeamCfg BendCfg = Cfg;
		BendCfg.K = Cfg.K * 0.42;
		BendCfg.DeformThreshold = Cfg.DeformThreshold * 0.75;

		for (int32 R = 0; R < Rows; ++R)
		{
			for (int32 C = 0; C < Cols; ++C)
			{
				if (C + 1 < Cols) AddBeam(GridIds[R][C], GridIds[R][C + 1], Cfg);
				if (R + 1 < Rows) AddBeam(GridIds[R][C], GridIds[R + 1][C], Cfg);
				if (R + 1 < Rows && C + 1 < Cols)
				{
					AddBeam(GridIds[R][C], GridIds[R + 1][C + 1], Cfg);
					AddBeam(GridIds[R][C + 1], GridIds[R + 1][C], Cfg);
				}
				if (C + 2 < Cols) AddBeam(GridIds[R][C], GridIds[R][C + 2], BendCfg);
				if (R + 2 < Rows) AddBeam(GridIds[R][C], GridIds[R + 2][C], BendCfg);
			}
		}
	}

	void FKineticSoftBodyCar::RefineFront()
	{
		FBeamCfg Web;
		Web.Type = EBeamType::Web;
		Web.Zone = EZoneType::Front;
		Web.K = 64000.0;
		Web.Zeta = 0.32;
		Web.DeformThreshold = 0.044;
		Web.PlasticRate = 0.55;
		Web.BreakThreshold = 0.62;
		Web.MinLenRatio = 0.24;

		const TCHAR* Sides[2] = { TEXT("l"), TEXT("r") };
		const TCHAR* Slices[3] = { TEXT("f0"), TEXT("f05"), TEXT("f1") };
		const TCHAR* Rows[2] = { TEXT("b"), TEXT("t") };

		for (int32 Si = 0; Si < 2; ++Si)
		{
			bool bHasPrev = false;
			FName Prev[2];
			for (int32 Level = 0; Level < 3; ++Level)
			{
				FName Pair[2];
				for (int32 Ri = 0; Ri < 2; ++Ri)
				{
					const FName IdA(*FString::Printf(TEXT("%s_%s%s"), Slices[Level], Rows[Ri], Sides[Si]));
					const FName IdB(*FString::Printf(TEXT("%s_%sm"), Slices[Level], Rows[Ri]));
					const int32 IdxA = NodeMap[IdA];
					const int32 IdxB = NodeMap[IdB];
					const double Mass = 4.0 + static_cast<double>(Level);

					Nodes[IdxA].Mass -= Mass * 0.5;
					Nodes[IdxA].InvMass = 1.0 / Nodes[IdxA].Mass;
					Nodes[IdxB].Mass -= Mass * 0.5;
					Nodes[IdxB].InvMass = 1.0 / Nodes[IdxB].Mass;

					const double Lx = (Nodes[IdxA].Lx + Nodes[IdxB].Lx) * 0.5;
					const double Ly = (Nodes[IdxA].Ly + Nodes[IdxB].Ly) * 0.5;
					const double Lz = (Nodes[IdxA].Lz + Nodes[IdxB].Lz) * 0.5;
					const FName NewId(*FString::Printf(TEXT("%s_web_%s%s"), Slices[Level], Rows[Ri], Sides[Si]));

					FNodeOpts Opts;
					Opts.Zone = EZoneType::Front;
					Opts.Radius = 0.115;
					AddNode(NewId, Lx, Ly, Lz, Mass, Opts);
					Pair[Ri] = NewId;

					const FName OppId(*FString::Printf(TEXT("%s_%s%s"), Slices[Level], Rows[1 - Ri], Sides[Si]));
					AddBeam(NewId, IdA, Web);
					AddBeam(NewId, IdB, Web);
					AddBeam(NewId, OppId, Web);

					if (bHasPrev)
					{
						FBeamCfg RailWeb = Web;
						RailWeb.K = 90000.0 + static_cast<double>(Level) * 18000.0;
						RailWeb.YieldM = CRUSH_STAGES[Level - 1].YieldM;
						AddBeam(Prev[Ri], NewId, RailWeb);
						AddBeam(Prev[1 - Ri], NewId, Web);
					}
				}
				AddBeam(Pair[0], Pair[1], Web);
				Prev[0] = Pair[0];
				Prev[1] = Pair[1];
				bHasPrev = true;
			}
		}
	}

	void FKineticSoftBodyCar::BuildTopology()
	{
		auto NOpt = [](EZoneType Zone, double Radius) -> FNodeOpts
		{
			FNodeOpts O;
			O.Zone = Zone;
			O.Radius = Radius;
			return O;
		};

		// Slice F0: Front Radiator Core
		AddNode(TEXT("f0_bl"),  0.74, 0.30,  2.14, 14, NOpt(EZoneType::Front, 0.085));
		AddNode(TEXT("f0_bm"),  0.00, 0.30,  2.20, 14, NOpt(EZoneType::Front, 0.085));
		AddNode(TEXT("f0_br"), -0.74, 0.30,  2.14, 14, NOpt(EZoneType::Front, 0.085));
		AddNode(TEXT("f0_tl"),  0.72, 0.76,  2.10, 12, NOpt(EZoneType::Front, 0.13));
		AddNode(TEXT("f0_tm"),  0.00, 0.78,  2.16, 12, NOpt(EZoneType::Front, 0.13));
		AddNode(TEXT("f0_tr"), -0.72, 0.76,  2.10, 12, NOpt(EZoneType::Front, 0.13));

		// Slice F05: Mid Front Crumple Bay
		AddNode(TEXT("f05_bl"),  0.76, 0.30,  1.78, 18, NOpt(EZoneType::Front, 0.09));
		AddNode(TEXT("f05_bm"),  0.00, 0.30,  1.80, 18, NOpt(EZoneType::Front, 0.09));
		AddNode(TEXT("f05_br"), -0.76, 0.30,  1.78, 18, NOpt(EZoneType::Front, 0.09));
		AddNode(TEXT("f05_tl"),  0.76, 0.84,  1.76, 14, NOpt(EZoneType::Front, 0.13));
		AddNode(TEXT("f05_tm"),  0.00, 0.86,  1.78, 14, NOpt(EZoneType::Front, 0.13));
		AddNode(TEXT("f05_tr"), -0.76, 0.84,  1.76, 14, NOpt(EZoneType::Front, 0.13));

		// Slice F1: Front Axle / Shock Towers
		AddNode(TEXT("f1_bl"),  0.74, 0.30,  1.37, 34, NOpt(EZoneType::Front, 0.15));
		AddNode(TEXT("f1_bm"),  0.00, 0.32,  1.37, 42, NOpt(EZoneType::Front, 0.17));
		AddNode(TEXT("f1_br"), -0.74, 0.30,  1.37, 34, NOpt(EZoneType::Front, 0.15));
		AddNode(TEXT("f1_tl"),  0.76, 0.89,  1.37, 26, NOpt(EZoneType::Front, 0.13));
		AddNode(TEXT("f1_tm"),  0.00, 0.88,  1.37, 22, NOpt(EZoneType::Front, 0.13));
		AddNode(TEXT("f1_tr"), -0.76, 0.89,  1.37, 26, NOpt(EZoneType::Front, 0.13));

		// Rigid BMW S65 4.0L V8 Engine Block (5 nodes)
		AddNode(TEXT("eng_fl"),  0.22, 0.44,  1.48, 48, NOpt(EZoneType::Front, 0.20));
		AddNode(TEXT("eng_fr"), -0.22, 0.44,  1.48, 48, NOpt(EZoneType::Front, 0.20));
		AddNode(TEXT("eng_rl"),  0.22, 0.43,  0.90, 48, NOpt(EZoneType::Front, 0.20));
		AddNode(TEXT("eng_rr"), -0.22, 0.43,  0.90, 48, NOpt(EZoneType::Front, 0.20));
		AddNode(TEXT("engine"),  0.00, 0.65,  1.20, 36, NOpt(EZoneType::Front, 0.19));

		// Slice C0: Firewall / A-Pillar
		AddNode(TEXT("c0_bl"),  0.80, 0.28,  0.62, 44, NOpt(EZoneType::Cabin, 0.15));
		AddNode(TEXT("c0_bm"),  0.00, 0.28,  0.62, 38, NOpt(EZoneType::Cabin, 0.15));
		AddNode(TEXT("c0_br"), -0.80, 0.28,  0.62, 44, NOpt(EZoneType::Cabin, 0.15));
		AddNode(TEXT("c0_ml"),  0.84, 0.94,  0.62, 28, NOpt(EZoneType::Cabin, 0.13));
		AddNode(TEXT("c0_mm"),  0.00, 0.95,  0.64, 22, NOpt(EZoneType::Cabin, 0.13));
		AddNode(TEXT("c0_mr"), -0.84, 0.94,  0.62, 28, NOpt(EZoneType::Cabin, 0.13));
		AddNode(TEXT("c0_rl"),  0.60, 1.40,  0.02, 16, NOpt(EZoneType::Cabin, 0.12));
		AddNode(TEXT("c0_rm"),  0.00, 1.43,  0.05, 14, NOpt(EZoneType::Cabin, 0.12));
		AddNode(TEXT("c0_rr"), -0.60, 1.40,  0.02, 16, NOpt(EZoneType::Cabin, 0.12));

		// Slice C1: B-Pillar / Safety Cell
		AddNode(TEXT("c1_bl"),  0.80, 0.28, -0.36, 50, NOpt(EZoneType::Cabin, 0.15));
		AddNode(TEXT("c1_bm"),  0.00, 0.28, -0.36, 44, NOpt(EZoneType::Cabin, 0.15));
		AddNode(TEXT("c1_br"), -0.80, 0.28, -0.36, 50, NOpt(EZoneType::Cabin, 0.15));
		AddNode(TEXT("c1_ml"),  0.84, 0.95, -0.36, 26, NOpt(EZoneType::Cabin, 0.13));
		AddNode(TEXT("c1_mm"),  0.00, 0.95, -0.36, 22, NOpt(EZoneType::Cabin, 0.13));
		AddNode(TEXT("c1_mr"), -0.84, 0.95, -0.36, 26, NOpt(EZoneType::Cabin, 0.13));
		AddNode(TEXT("c1_rl"),  0.60, 1.42, -0.46, 16, NOpt(EZoneType::Cabin, 0.12));
		AddNode(TEXT("c1_rm"),  0.00, 1.45, -0.46, 14, NOpt(EZoneType::Cabin, 0.12));
		AddNode(TEXT("c1_rr"), -0.60, 1.42, -0.46, 16, NOpt(EZoneType::Cabin, 0.12));

		// Slice R0: Rear Axle / C-Pillar
		AddNode(TEXT("r0_bl"),  0.76, 0.30, -1.37, 46, NOpt(EZoneType::Rear, 0.15));
		AddNode(TEXT("r0_bm"),  0.00, 0.30, -1.37, 44, NOpt(EZoneType::Rear, 0.15));
		AddNode(TEXT("r0_br"), -0.76, 0.30, -1.37, 46, NOpt(EZoneType::Rear, 0.15));
		AddNode(TEXT("r0_ml"),  0.80, 0.96, -1.37, 28, NOpt(EZoneType::Rear, 0.13));
		AddNode(TEXT("r0_mm"),  0.00, 0.97, -1.37, 22, NOpt(EZoneType::Rear, 0.13));
		AddNode(TEXT("r0_mr"), -0.80, 0.96, -1.37, 28, NOpt(EZoneType::Rear, 0.13));
		AddNode(TEXT("r0_rl"),  0.58, 1.36, -1.04, 15, NOpt(EZoneType::Cabin, 0.12));
		AddNode(TEXT("r0_rm"),  0.00, 1.39, -1.04, 13, NOpt(EZoneType::Cabin, 0.12));
		AddNode(TEXT("r0_rr"), -0.58, 1.36, -1.04, 15, NOpt(EZoneType::Cabin, 0.12));

		// Slice R1: Trunk Tail
		AddNode(TEXT("r1_bl"),  0.74, 0.34, -2.18, 22, NOpt(EZoneType::Rear, 0.14));
		AddNode(TEXT("r1_bm"),  0.00, 0.34, -2.22, 22, NOpt(EZoneType::Rear, 0.14));
		AddNode(TEXT("r1_br"), -0.74, 0.34, -2.18, 22, NOpt(EZoneType::Rear, 0.14));
		AddNode(TEXT("r1_tl"),  0.74, 0.92, -2.16, 16, NOpt(EZoneType::Rear, 0.13));
		AddNode(TEXT("r1_tm"),  0.00, 0.94, -2.20, 16, NOpt(EZoneType::Rear, 0.13));
		AddNode(TEXT("r1_tr"), -0.74, 0.92, -2.16, 16, NOpt(EZoneType::Rear, 0.13));

		const FName SF0[6]  = { TEXT("f0_bl"),  TEXT("f0_bm"),  TEXT("f0_br"),  TEXT("f0_tl"),  TEXT("f0_tm"),  TEXT("f0_tr") };
		const FName SF05[6] = { TEXT("f05_bl"), TEXT("f05_bm"), TEXT("f05_br"), TEXT("f05_tl"), TEXT("f05_tm"), TEXT("f05_tr") };
		const FName SF1[6]  = { TEXT("f1_bl"),  TEXT("f1_bm"),  TEXT("f1_br"),  TEXT("f1_tl"),  TEXT("f1_tm"),  TEXT("f1_tr") };
		const FName SC0[6]  = { TEXT("c0_bl"),  TEXT("c0_bm"),  TEXT("c0_br"),  TEXT("c0_ml"),  TEXT("c0_mm"),  TEXT("c0_mr") };
		const FName SC1[6]  = { TEXT("c1_bl"),  TEXT("c1_bm"),  TEXT("c1_br"),  TEXT("c1_ml"),  TEXT("c1_mm"),  TEXT("c1_mr") };
		const FName SR0[6]  = { TEXT("r0_bl"),  TEXT("r0_bm"),  TEXT("r0_br"),  TEXT("r0_ml"),  TEXT("r0_mm"),  TEXT("r0_mr") };
		const FName SR1[6]  = { TEXT("r1_bl"),  TEXT("r1_bm"),  TEXT("r1_br"),  TEXT("r1_tl"),  TEXT("r1_tm"),  TEXT("r1_tr") };

		FBeamCfg Front1; Front1.Type = EBeamType::Crumple; Front1.Zone = EZoneType::Front; Front1.K = 64000; Front1.Zeta = 0.36; Front1.DeformThreshold = 0.018; Front1.PlasticRate = 0.78; Front1.MinLenRatio = 0.22; Front1.BreakThreshold = 0.78;
		FBeamCfg Front2; Front2.Type = EBeamType::Crumple; Front2.Zone = EZoneType::Front; Front2.K = 90000; Front2.Zeta = 0.35; Front2.DeformThreshold = 0.024; Front2.PlasticRate = 0.70; Front2.MinLenRatio = 0.26; Front2.BreakThreshold = 0.74;
		FBeamCfg Front3; Front3.Type = EBeamType::Crumple; Front3.Zone = EZoneType::Front; Front3.K = 136000; Front3.Zeta = 0.33; Front3.DeformThreshold = 0.032; Front3.PlasticRate = 0.62; Front3.MinLenRatio = 0.34; Front3.BreakThreshold = 0.68;
		FBeamCfg Cabin;  Cabin.Type  = EBeamType::Cabin;   Cabin.Zone  = EZoneType::Cabin; Cabin.K  = 425500; Cabin.Zeta  = 0.31; Cabin.DeformThreshold  = 0.052; Cabin.PlasticRate  = 0.56; Cabin.MinLenRatio  = 0.42; Cabin.BreakThreshold  = 0.54;
		FBeamCfg Roof;   Roof.Type   = EBeamType::Cabin;   Roof.Zone   = EZoneType::Cabin; Roof.K   = 244200; Roof.Zeta   = 0.31; Roof.DeformThreshold   = 0.044; Roof.PlasticRate   = 0.58; Roof.MinLenRatio   = 0.38; Roof.BreakThreshold   = 0.48;
		FBeamCfg Rear;   Rear.Type   = EBeamType::Crumple; Rear.Zone   = EZoneType::Rear;  Rear.K   = 96000;  Rear.Zeta   = 0.35; Rear.DeformThreshold   = 0.026; Rear.PlasticRate   = 0.66; Rear.MinLenRatio   = 0.28; Rear.BreakThreshold   = 0.70;

		RefineFront();
		LinkWideSlice(SF0, Front1);
		LinkWideSlice(SF05, Front2);
		LinkWideSlice(SF1, Front3);
		LinkWideSlice(SC0, Cabin);
		LinkWideSlice(SC1, Cabin);
		LinkWideSlice(SR0, Cabin);
		LinkWideSlice(SR1, Rear);

		LinkWideSlicePair(SF0, SF05, Front1, &CRUSH_STAGES[0]);
		LinkWideSlicePair(SF05, SF1, Front2, &CRUSH_STAGES[1]);
		LinkWideSlicePair(SF1, SC0,  Front3, &CRUSH_STAGES[2]);
		LinkWideSlicePair(SC0, SC1, Cabin);
		LinkWideSlicePair(SC1, SR0, Cabin);
		LinkWideSlicePair(SR0, SR1, Rear);

		// Rigid V8 block
		FBeamCfg RigidEng;
		RigidEng.Type = EBeamType::Frame; RigidEng.Zone = EZoneType::Engine;
		RigidEng.K = 340000; RigidEng.Zeta = 0.34; RigidEng.DeformThreshold = 0.35;
		RigidEng.PlasticRate = 0.08; RigidEng.MinLenRatio = 0.88; RigidEng.BreakThreshold = 0.95;
		const FName EngNodes[5] = { TEXT("eng_fl"), TEXT("eng_fr"), TEXT("eng_rl"), TEXT("eng_rr"), TEXT("engine") };
		for (int32 I = 0; I < 5; ++I)
		{
			for (int32 J = I + 1; J < 5; ++J) AddBeam(EngNodes[I], EngNodes[J], RigidEng);
		}

		// Engine mounts
		FBeamCfg EngMount;
		EngMount.Type = EBeamType::Crumple; EngMount.Zone = EZoneType::Front;
		EngMount.K = 135000; EngMount.Zeta = 0.36; EngMount.DeformThreshold = 0.055;
		EngMount.PlasticRate = 0.52; EngMount.MinLenRatio = 0.45; EngMount.BreakThreshold = 0.58;
		AddBeam(TEXT("eng_fl"), TEXT("f1_bl"), EngMount);
		AddBeam(TEXT("eng_fr"), TEXT("f1_br"), EngMount);
		AddBeam(TEXT("eng_fl"), TEXT("f1_bm"), EngMount);
		AddBeam(TEXT("eng_fr"), TEXT("f1_bm"), EngMount);
		FBeamCfg EngMount95 = EngMount; EngMount95.K = 95000;
		AddBeam(TEXT("eng_fl"), TEXT("f05_bm"), EngMount95);
		AddBeam(TEXT("eng_fr"), TEXT("f05_bm"), EngMount95);
		AddBeam(TEXT("eng_rl"), TEXT("c0_bl"), EngMount);
		AddBeam(TEXT("eng_rr"), TEXT("c0_br"), EngMount);
		AddBeam(TEXT("eng_rl"), TEXT("c0_bm"), EngMount);
		AddBeam(TEXT("eng_rr"), TEXT("c0_bm"), EngMount);
		FBeamCfg EngMount85 = EngMount; EngMount85.K = 85000;
		AddBeam(TEXT("engine"), TEXT("f1_tl"), EngMount85);
		AddBeam(TEXT("engine"), TEXT("f1_tr"), EngMount85);
		FBeamCfg EngMount110 = EngMount; EngMount110.K = 110000;
		AddBeam(TEXT("engine"), TEXT("c0_mm"), EngMount110);

		// Roof
		const FName SRoof0[6] = { TEXT("c0_ml"), TEXT("c0_mm"), TEXT("c0_mr"), TEXT("c0_rl"), TEXT("c0_rm"), TEXT("c0_rr") };
		const FName SRoof1[6] = { TEXT("c1_ml"), TEXT("c1_mm"), TEXT("c1_mr"), TEXT("c1_rl"), TEXT("c1_rm"), TEXT("c1_rr") };
		const FName SRoof2[6] = { TEXT("r0_ml"), TEXT("r0_mm"), TEXT("r0_mr"), TEXT("r0_rl"), TEXT("r0_rm"), TEXT("r0_rr") };
		LinkWideSlice(SRoof0, Roof);
		LinkWideSlice(SRoof1, Roof);
		LinkWideSlice(SRoof2, Roof);
		LinkWideSlicePair(SRoof0, SRoof1, Roof);
		LinkWideSlicePair(SRoof1, SRoof2, Roof);

		const FName Pillars[8][2] = {
			{ TEXT("c0_rl"), TEXT("c0_bl") }, { TEXT("c0_rr"), TEXT("c0_br") }, { TEXT("c0_rm"), TEXT("c0_bm") },
			{ TEXT("c1_rl"), TEXT("c1_bl") }, { TEXT("c1_rr"), TEXT("c1_br") },
			{ TEXT("r0_rl"), TEXT("r0_bl") }, { TEXT("r0_rr"), TEXT("r0_br") }, { TEXT("r0_rm"), TEXT("r0_bm") }
		};
		for (int32 I = 0; I < 8; ++I) AddBeam(Pillars[I][0], Pillars[I][1], Roof);

		// 4-Wheel M-Sport Coilover Suspension
		struct FWheelDef
		{
			FName Id; EPartId Part; double X, Y, Z;
			FName Tower, OppSub, Fwd, Aft, LowerSub;
			bool bIsFront; double Side;
		};
		const FWheelDef WDefs[4] = {
			{ TEXT("w_fl"), EPartId::WheelFL,  0.79, 0.34,  1.37, TEXT("f1_tl"), TEXT("f1_br"), TEXT("f05_bl"), TEXT("c0_bl"), TEXT("f1_bl"), true,   1.0 },
			{ TEXT("w_fr"), EPartId::WheelFR, -0.79, 0.34,  1.37, TEXT("f1_tr"), TEXT("f1_bl"), TEXT("f05_br"), TEXT("c0_br"), TEXT("f1_br"), true,  -1.0 },
			{ TEXT("w_rl"), EPartId::WheelRL,  0.79, 0.34, -1.37, TEXT("r0_ml"), TEXT("r0_br"), TEXT("c1_bl"),  TEXT("r1_bl"), TEXT("r0_bl"), false,  1.0 },
			{ TEXT("w_rr"), EPartId::WheelRR, -0.79, 0.34, -1.37, TEXT("r0_mr"), TEXT("r0_bl"), TEXT("c1_br"),  TEXT("r1_br"), TEXT("r0_br"), false, -1.0 },
		};

		for (int32 Idx = 0; Idx < 4; ++Idx)
		{
			const FWheelDef& WD = WDefs[Idx];
			FNodeOpts WOpt;
			WOpt.Radius = 0.34;
			WOpt.PartId = WD.Part;
			WOpt.Zone = EZoneType::Suspension;
			WOpt.bIsWheel = true;
			WOpt.WheelIndex = Idx;
			const int32 WnIdx = AddNode(WD.Id, WD.X, WD.Y, WD.Z, 25.0, WOpt);
			const int32 TowerIdx = NodeMap[WD.Tower];
			const FSoftNode& Wn = Nodes[WnIdx];
			const FSoftNode& Tn = Nodes[TowerIdx];
			const double RideStrutLen = FMath::Sqrt(
				FMath::Square(Tn.X - Wn.X) + FMath::Square(Tn.Y - Wn.Y) + FMath::Square(Tn.Z - Wn.Z));
			constexpr double Preload = 0.135;

			FBeamCfg StrutCfg;
			StrutCfg.Type = EBeamType::Strut;
			StrutCfg.Zone = EZoneType::Suspension;
			StrutCfg.K = WD.bIsFront ? 30500.0 : 28500.0;
			StrutCfg.D = WD.bIsFront ? 2650.0 : 2500.0;
			StrutCfg.RestLen = RideStrutLen + Preload;
			StrutCfg.DeformThreshold = 0.38;
			StrutCfg.PlasticRate = 0.35;
			StrutCfg.BreakThreshold = 0.62;
			StrutCfg.PartMount = WD.Part;
			StrutCfg.bIsStrut = true;
			StrutCfg.BumpStopLen = RideStrutLen - 0.10;
			StrutCfg.DroopStopLen = RideStrutLen + 0.15;
			const int32 StrutIdx = AddBeam(WD.Id, WD.Tower, StrutCfg);

			FBeamCfg WishCfg;
			WishCfg.Type = EBeamType::Wishbone;
			WishCfg.Zone = EZoneType::Suspension;
			WishCfg.K = 145000.0;
			WishCfg.Zeta = 0.30;
			WishCfg.DeformThreshold = 0.085;
			WishCfg.PlasticRate = 0.48;
			WishCfg.BreakThreshold = 0.28;
			WishCfg.PartMount = WD.Part;

			const int32 LatIdx = AddBeam(WD.Id, WD.OppSub, WishCfg);
			const int32 RearIdx = AddBeam(WD.Id, WD.Aft, WishCfg);
			FBeamCfg FwdWish = WishCfg; FwdWish.K = 115000.0; FwdWish.BreakThreshold = 0.26;
			const int32 FwdIdx = AddBeam(WD.Id, WD.Fwd, FwdWish);

			FSoftWheel W;
			W.Index = Idx;
			W.Id = WD.Id;
			W.PartId = WD.Part;
			W.NodeIndex = WnIdx;
			W.TowerNodeIndex = TowerIdx;
			W.LowerSubNodeIndex = NodeMap[WD.LowerSub];
			W.AftAnchorNodeIndex = NodeMap[WD.Aft];
			W.FwdAnchorNodeIndex = NodeMap[WD.Fwd];
			W.StrutBeamIndex = StrutIdx;
			W.FrontArmBeamIndex = FwdIdx;
			W.RearArmBeamIndex = RearIdx;
			W.LateralArmBeamIndex = LatIdx;
			W.RideStrutLen = RideStrutLen;
			W.bIsFront = WD.bIsFront;
			W.Side = WD.Side;
			Wheels.Add(W);
		}

		BuildDetachablePanels();

		TotalMass = 0.0;
		for (const FSoftNode& N : Nodes) TotalMass += N.Mass;
	}

	void FKineticSoftBodyCar::BuildDetachablePanels()
	{
		// 1) Front Bumper (5 x 2)
		const double FbXs[5] = { -0.84, -0.44, 0.00, 0.44, 0.84 };
		const double FbZs[5] = {  2.18,  2.30, 2.35, 2.30, 2.18 };
		TArray<TArray<FName>> FbGrid;
		FbGrid.SetNum(2);
		for (int32 R = 0; R < 2; ++R)
		{
			const double Y = (R == 0) ? 0.27 : 0.56;
			for (int32 C = 0; C < 5; ++C)
			{
				const FName Id(*FString::Printf(TEXT("fb_%d_%d"), R, C));
				FNodeOpts Opt; Opt.PartId = EPartId::FrontBumper; Opt.Zone = EZoneType::Front; Opt.Radius = 0.085;
				AddNode(Id, FbXs[C], Y, FbZs[C], 3.2, Opt);
				FbGrid[R].Add(Id);
			}
		}
		FBeamCfg FbPanel;
		FbPanel.Type = EBeamType::Panel; FbPanel.Zone = EZoneType::Front; FbPanel.K = 38000; FbPanel.Zeta = 0.32;
		FbPanel.DeformThreshold = 0.02; FbPanel.PlasticRate = 0.72; FbPanel.MinLenRatio = 0.30; FbPanel.BreakThreshold = 0.72;
		LinkPanelGrid(FbGrid, FbPanel);

		FBeamCfg FbMount;
		FbMount.Type = EBeamType::Mount; FbMount.Zone = EZoneType::Front; FbMount.K = 24000; FbMount.Zeta = 0.32;
		FbMount.DeformThreshold = 0.04; FbMount.PlasticRate = 0.45; FbMount.BreakThreshold = 0.26; FbMount.PartMount = EPartId::FrontBumper;
		const FName FbTB[5] = { TEXT("f0_br"), TEXT("f0_br"), TEXT("f0_bm"), TEXT("f0_bl"), TEXT("f0_bl") };
		const FName FbTT[5] = { TEXT("f0_tr"), TEXT("f0_tr"), TEXT("f0_tm"), TEXT("f0_tl"), TEXT("f0_tl") };
		for (int32 C = 0; C < 5; ++C)
		{
			AddBeam(FbGrid[0][C], FbTB[C], FbMount);
			AddBeam(FbGrid[1][C], FbTT[C], FbMount);
		}
		AddBeam(FbGrid[0][0], TEXT("f0_tr"), FbMount);
		AddBeam(FbGrid[0][4], TEXT("f0_tl"), FbMount);
		AddBeam(FbGrid[1][2], TEXT("f0_bm"), FbMount);

		// 2) Hood (3 x 3)
		const double HdXs[3] = { -0.74, 0.00, 0.74 };
		const double HdZ[3] = { 2.14, 1.40, 0.65 };
		const double HdYBase[3] = { 0.77, 0.88, 0.95 };
		const double HdYMid[3] = { 0.80, 0.93, 0.99 };
		TArray<TArray<FName>> HdGrid;
		HdGrid.SetNum(3);
		for (int32 R = 0; R < 3; ++R)
		{
			for (int32 C = 0; C < 3; ++C)
			{
				const FName Id(*FString::Printf(TEXT("hd_%d_%d"), R, C));
				FNodeOpts Opt; Opt.PartId = EPartId::Hood; Opt.Zone = EZoneType::Front; Opt.Radius = 0.10;
				AddNode(Id, HdXs[C], (C == 1 ? HdYMid[R] : HdYBase[R]), HdZ[R], 3.0, Opt);
				HdGrid[R].Add(Id);
			}
		}
		FBeamCfg HdPanel;
		HdPanel.Type = EBeamType::Panel; HdPanel.Zone = EZoneType::Front; HdPanel.K = 34000; HdPanel.Zeta = 0.32;
		HdPanel.DeformThreshold = 0.018; HdPanel.PlasticRate = 0.74; HdPanel.MinLenRatio = 0.30; HdPanel.BreakThreshold = 0.75;
		LinkPanelGrid(HdGrid, HdPanel);

		FBeamCfg HdLatch;
		HdLatch.Type = EBeamType::Mount; HdLatch.Zone = EZoneType::Front; HdLatch.PartMount = EPartId::Hood;
		HdLatch.Joint = EJointType::Latch; HdLatch.K = 95000; HdLatch.Zeta = 0.48; HdLatch.ReleaseM = 0.045;
		FBeamCfg HdHinge = HdLatch; HdHinge.Joint = EJointType::Hinge; HdHinge.K = 185000; HdHinge.ReleaseM = 0.085;
		FBeamCfg HdBrace;
		HdBrace.Type = EBeamType::Mount; HdBrace.Zone = EZoneType::Front; HdBrace.PartMount = EPartId::Hood;
		HdBrace.K = 24000; HdBrace.Zeta = 0.32; HdBrace.DeformThreshold = 0.04; HdBrace.BreakThreshold = 0.18;

		AddBeam(TEXT("hd_0_0"), TEXT("f0_tr"), HdLatch);
		AddBeam(TEXT("hd_0_1"), TEXT("f0_tm"), HdLatch);
		AddBeam(TEXT("hd_0_2"), TEXT("f0_tl"), HdLatch);
		AddBeam(TEXT("hd_0_0"), TEXT("f05_tr"), HdBrace);
		AddBeam(TEXT("hd_0_2"), TEXT("f05_tl"), HdBrace);
		AddBeam(TEXT("hd_1_0"), TEXT("f1_tr"), HdBrace);
		AddBeam(TEXT("hd_1_2"), TEXT("f1_tl"), HdBrace);
		AddBeam(TEXT("hd_2_0"), TEXT("c0_mr"), HdHinge);
		AddBeam(TEXT("hd_2_2"), TEXT("c0_ml"), HdHinge);
		AddBeam(TEXT("hd_2_0"), TEXT("f1_tr"), HdBrace);
		AddBeam(TEXT("hd_2_2"), TEXT("f1_tl"), HdBrace);

		// 3) Doors FL & FR (3 x 2 each)
		struct FDoorDef { EPartId Key; double Side; const TCHAR* Pref; FName AB, AM, BB, BM; };
		const FDoorDef DDefs[2] = {
			{ EPartId::DoorFL,  1.0, TEXT("dl"), TEXT("c0_bl"), TEXT("c0_ml"), TEXT("c1_bl"), TEXT("c1_ml") },
			{ EPartId::DoorFR, -1.0, TEXT("dr"), TEXT("c0_br"), TEXT("c0_mr"), TEXT("c1_br"), TEXT("c1_mr") }
		};
		const double DoorZ[3] = { 0.60, 0.12, -0.36 };
		for (int32 Di = 0; Di < 2; ++Di)
		{
			const FDoorDef& DD = DDefs[Di];
			const double X = DD.Side * 0.89;
			TArray<TArray<FName>> DGrid;
			DGrid.SetNum(2);
			for (int32 R = 0; R < 2; ++R)
			{
				const double Y = (R == 0) ? 0.31 : 0.93;
				for (int32 C = 0; C < 3; ++C)
				{
					const FName Id(*FString::Printf(TEXT("%s_%d_%d"), DD.Pref, R, C));
					FNodeOpts Opt; Opt.PartId = DD.Key; Opt.Zone = EZoneType::Cabin; Opt.Radius = 0.10;
					AddNode(Id, X, Y, DoorZ[C], 4.2, Opt);
					DGrid[R].Add(Id);
				}
			}
			FBeamCfg DPanel;
			DPanel.Type = EBeamType::Panel; DPanel.Zone = EZoneType::Cabin; DPanel.K = 40000; DPanel.Zeta = 0.32;
			DPanel.DeformThreshold = 0.022; DPanel.PlasticRate = 0.68; DPanel.MinLenRatio = 0.32; DPanel.BreakThreshold = 0.72;
			LinkPanelGrid(DGrid, DPanel);

			FBeamCfg DHinge;
			DHinge.Type = EBeamType::Mount; DHinge.Zone = EZoneType::Cabin; DHinge.K = 210000; DHinge.Zeta = 0.46;
			DHinge.Joint = EJointType::Hinge; DHinge.ReleaseM = 0.075; DHinge.PartMount = DD.Key;
			FBeamCfg DLatch = DHinge; DLatch.K = 160000; DLatch.Joint = EJointType::Latch; DLatch.ReleaseM = 0.055;

			AddBeam(DGrid[0][0], DD.AB, DHinge);
			AddBeam(DGrid[1][0], DD.AM, DHinge);
			AddBeam(DGrid[0][2], DD.BB, DLatch);
			AddBeam(DGrid[1][2], DD.BM, DLatch);
		}

		// 4) Rear Bumper (3 x 2)
		const double RbXs[3] = { 0.82, 0.00, -0.82 };
		const double RbZs[3] = { -2.24, -2.32, -2.24 };
		TArray<TArray<FName>> RbGrid;
		RbGrid.SetNum(2);
		for (int32 R = 0; R < 2; ++R)
		{
			const double Y = (R == 0) ? 0.28 : 0.64;
			for (int32 C = 0; C < 3; ++C)
			{
				const FName Id(*FString::Printf(TEXT("rb_%d_%d"), R, C));
				FNodeOpts Opt; Opt.PartId = EPartId::RearBumper; Opt.Zone = EZoneType::Rear; Opt.Radius = 0.095;
				AddNode(Id, RbXs[C], Y, RbZs[C], 1.9, Opt);
				RbGrid[R].Add(Id);
			}
		}
		FBeamCfg RbPanel;
		RbPanel.Type = EBeamType::Panel; RbPanel.Zone = EZoneType::Rear; RbPanel.K = 46000; RbPanel.Zeta = 0.34;
		RbPanel.DeformThreshold = 0.03; RbPanel.PlasticRate = 0.65; RbPanel.MinLenRatio = 0.34; RbPanel.BreakThreshold = 0.78;
		LinkPanelGrid(RbGrid, RbPanel);

		FBeamCfg RbMount;
		RbMount.Type = EBeamType::Mount; RbMount.Zone = EZoneType::Rear; RbMount.K = 68000; RbMount.Zeta = 0.36;
		RbMount.DeformThreshold = 0.10; RbMount.BreakThreshold = 0.58; RbMount.PartMount = EPartId::RearBumper;
		const FName RbTB[3] = { TEXT("r1_bl"), TEXT("r1_bm"), TEXT("r1_br") };
		const FName RbTT[3] = { TEXT("r1_tl"), TEXT("r1_tm"), TEXT("r1_tr") };
		for (int32 C = 0; C < 3; ++C)
		{
			AddBeam(RbGrid[0][C], RbTB[C], RbMount);
			AddBeam(RbGrid[1][C], RbTT[C], RbMount);
		}
		AddBeam(RbGrid[0][0], TEXT("r1_tl"), RbMount);
		AddBeam(RbGrid[0][2], TEXT("r1_tr"), RbMount);
	}

	void FKineticSoftBodyCar::SetInitialVelocity(double InSpeedKmh)
	{
		const double V = InSpeedKmh / 3.6;
		const double Fx = FMath::Sin(SpawnYaw);
		const double Fz = FMath::Cos(SpawnYaw);
		for (FSoftNode& N : Nodes)
		{
			N.Vx = Fx * V;
			N.Vy = 0.0;
			N.Vz = Fz * V;
		}
		PrevCabinVel = FVector(Fx * V, 0.0, Fz * V);
		Basis.Vel = PrevCabinVel;
		SpeedMs = V;
		SpeedKmh = InSpeedKmh;
	}

	void FKineticSoftBodyCar::Step(double FrameDt, FKineticPhysicsWorld& World)
	{
		if (!(FrameDt > 0.0)) return;
		if (!bEnergyInitialized)
		{
			Energy.Reset(Nodes, Beams, Basis);
			bEnergyInitialized = true;
		}
		PendingTime += FMath::Min(FrameDt, 0.1);
		while (PendingTime + 1e-12 >= TICK_DT)
		{
			PendingTime -= TICK_DT;
			Tick240Hz(TICK_DT, World);
		}
	}

	void FKineticSoftBodyCar::Tick240Hz(double ClampedDt, FKineticPhysicsWorld& World)
	{
		double Thr = Throttle;
		double Brk = Brake;
		if (bHasCruiseTarget && bEngineAlive && !bMajorCrashDetected)
		{
			const double Err = CruiseTargetSpeed - SpeedMs;
			const double Speed = CruiseTargetSpeed;
			const double RoadLoad = 4.0 * FMath::Min(Speed * 90.0, 85.0) + 0.5 * 1.225 * 0.25 * 2.22 * Speed * Speed;
			const double Traction = 9400.0 * ClampD(1.0 - Speed / 68.0, 0.22, 1.0);
			Thr = ClampD(RoadLoad / Traction + Err * 0.65, 0.0, 1.0);
			Brk = ClampD((-Err - 0.1) * 0.35, 0.0, 0.8);
		}

		const double SpeedFactor = ClampD(SpeedKmh / 120.0, 0.0, 1.0);
		const double MaxSteer = 0.56 - SpeedFactor * 0.34;
		const double TargetSteer = SteerInput * MaxSteer;
		const double SteerRate = (SteerInput == 0.0) ? 6.5 : 4.6;
		SteerAngle += (TargetSteer - SteerAngle) * ClampD(SteerRate * ClampedDt, 0.0, 1.0);

		if (Brk > 0.5 && SpeedKmh > 12.0 && !BrakingMeasure.bActive && !BrakingMeasure.bCompleted)
		{
			BrakingMeasure.bActive = true;
			BrakingMeasure.StartPosXZ = FVector2D(Basis.Pos.X, Basis.Pos.Z);
			BrakingMeasure.StartSpeedKmh = SpeedKmh;
			BrakingMeasure.SurfaceType = CurrentSurface.Type;
		}
		if (BrakingMeasure.bActive)
		{
			const double Dx = Basis.Pos.X - BrakingMeasure.StartPosXZ.X;
			const double Dz = Basis.Pos.Z - BrakingMeasure.StartPosXZ.Y;
			BrakingMeasure.Distance = FMath::Sqrt(Dx * Dx + Dz * Dz);
			if (SpeedKmh < 1.2 || bMajorCrashDetected)
			{
				BrakingMeasure.bActive = false;
				BrakingMeasure.bCompleted = true;
				BrakingMeasure.FinalDistance = BrakingMeasure.Distance;
			}
			else if (Brk < 0.1 && Thr > 0.2)
			{
				BrakingMeasure.bActive = false;
			}
		}

		constexpr int32 Substeps = 4;
		const double Dt = ClampedDt / static_cast<double>(Substeps);
		bAbsActive = false;
		bEspActive = false;
		bAquaplaningActive = false;

		for (int32 S = 0; S < Substeps; ++S)
		{
			ElapsedTime += Dt;
			Substep960Hz(Dt, World, Thr, Brk);
		}

		UpdateBasis(ClampedDt);
		UpdateTelemetry(ClampedDt, Thr);
		UpdatePartStates();

		const FVector& F = Basis.Forward;
		CrashMetrics.PillarLeftM = Shortening(Nodes[NodeMap[TEXT("c0_ml")]], Nodes[NodeMap[TEXT("c1_ml")]], F);
		CrashMetrics.PillarRightM = Shortening(Nodes[NodeMap[TEXT("c0_mr")]], Nodes[NodeMap[TEXT("c1_mr")]], F);
		if (FirstContact.bValid || bMajorCrashDetected)
		{
			const double Left = Shortening(Nodes[NodeMap[TEXT("f0_bl")]], Nodes[NodeMap[TEXT("c0_bl")]], F);
			const double Right = Shortening(Nodes[NodeMap[TEXT("f0_br")]], Nodes[NodeMap[TEXT("c0_br")]], F);
			if (FMath::Max(Left, Right) > CrashMetrics.PeakCrushM)
			{
				CrashMetrics.PeakCrushM = FMath::Max(Left, Right);
				CrashMetrics.PeakTime = ElapsedTime;
				CrashMetrics.PeakYaw = FMath::Atan2(F.X, F.Z);
				CrashMetrics.PeakSide = Left >= Right ? TEXT('L') : TEXT('R');
				const TCHAR* SideSuf = (Left >= Right) ? TEXT("_bl") : TEXT("_br");
				const FSoftNode* A = &Nodes[NodeMap[FName(*FString::Printf(TEXT("f0%s"), SideSuf))]];
				CrashMetrics.bPeakFolded = false;
				const TCHAR* Slices[3] = { TEXT("f05"), TEXT("f1"), TEXT("c0") };
				for (int32 I = 0; I < 3; ++I)
				{
					const FSoftNode* B = &Nodes[NodeMap[FName(*FString::Printf(TEXT("%s%s"), Slices[I], SideSuf))]];
					const double Loss = Shortening(*A, *B, F);
					CrashMetrics.PeakSectionsM[I] = Loss;
					if (Loss > A->Lz - B->Lz) CrashMetrics.bPeakFolded = true;
					A = B;
				}
			}
		}
	}

	void FKineticSoftBodyCar::Substep960Hz(double Dt, FKineticPhysicsWorld& World, double InThrottle, double InBrake)
	{
		const int32 NCount = Nodes.Num();
		for (int32 I = 0; I < NCount; ++I)
		{
			FSoftNode& N = Nodes[I];
			if (!Pulse.bInitialized)
			{
				N.PreX = N.Vx; N.PreY = N.Vy; N.PreZ = N.Vz;
			}
			N.DampX = N.DampY = N.DampZ = 0.0;
			N.DragX = N.DragZ = 0.0;
			N.Fx = 0.0;
			N.Fy = -N.Mass * GRAVITY;
			N.Fz = 0.0;
			N.bGroundContact = false;
			N.ContactIntensity = 0.0;
		}

		// Aero drag (Cd = 0.25, A = 2.22 m^2)
		const double VSq = SpeedMs * SpeedMs;
		if (VSq > 0.1)
		{
			const double DragForce = 0.5 * 1.225 * 0.25 * 2.22 * VSq;
			const double DragPerNode = DragForce / 18.0;
			const double InvV = 1.0 / FMath::Max(0.1, SpeedMs);
			const double Dvx = Basis.Vel.X * InvV;
			const double Dvz = Basis.Vel.Z * InvV;
			const int32 Limit = FMath::Min(18, NCount);
			for (int32 I = 0; I < Limit; ++I)
			{
				Nodes[I].Fx = Nodes[I].DragX = -Dvx * DragPerNode;
				Nodes[I].Fz = Nodes[I].DragZ = -Dvz * DragPerNode;
			}
		}

		const bool bDamageEnabled = (ElapsedTime > 0.25) || FirstContact.bValid;

		for (int32 I = 0; I < Beams.Num(); ++I)
		{
			FSoftBeam& Bm = Beams[I];
			if (Bm.bBroken) continue;

			FSoftNode& A = Nodes[Bm.A];
			FSoftNode& B = Nodes[Bm.B];
			if (Bm.Joint != EJointType::None)
			{
				ApplyJoint(Bm, A, B, Basis, Dt, bDamageEnabled);
				if (Bm.bBroken)
				{
					Energy.Fracture += BeamEnergy(Nodes, Basis, Bm);
				}
				else
				{
					const double X = Bm.D * (B.Vx - A.Vx);
					const double Y = Bm.D * (B.Vy - A.Vy);
					const double Z = Bm.D * (B.Vz - A.Vz);
					A.DampX += X; A.DampY += Y; A.DampZ += Z;
					B.DampX -= X; B.DampY -= Y; B.DampZ -= Z;
				}
				continue;
			}

			const double Dx = B.X - A.X;
			const double Dy = B.Y - A.Y;
			const double Dz = B.Z - A.Z;
			const double Dist = FMath::Sqrt(Dx * Dx + Dy * Dy + Dz * Dz);
			if (Dist < 1e-5) continue;

			if (Bm.bHasLastLength)
			{
				const double Along = (Dx * Bm.LastX + Dy * Bm.LastY + Dz * Bm.LastZ) / Bm.LastLength - Bm.LastLength;
				Energy.Integration += Bm.LastForce * Along + StoredBeamEnergy(Bm, Bm.LastLength) - StoredBeamEnergy(Bm, Dist);
			}
			Bm.bHasLastLength = true;
			Bm.LastLength = Dist;
			Bm.LastX = Dx; Bm.LastY = Dy; Bm.LastZ = Dz;

			const double InvDist = 1.0 / Dist;
			const double Nx = Dx * InvDist;
			const double Ny = Dy * InvDist;
			const double Nz = Dz * InvDist;

			if (Bm.YieldM > 0.0 && bDamageEnabled && Dist < Bm.RestLen)
			{
				CompressRail(Bm, Dist, CrashMetrics);
				A.DamageAccum = FMath::Max(A.DamageAccum, Bm.DeformRatio);
				B.DamageAccum = FMath::Max(B.DamageAccum, Bm.DeformRatio);
			}

			const double Stretch = Dist - Bm.RestLen;
			const double EffOrigLen = (Bm.Type == EBeamType::Mount) ? FMath::Max(Bm.OrigLen, 0.30) : Bm.OrigLen;
			const double Strain = FMath::Abs(Stretch) / EffOrigLen;

			const double RelVel = (B.Vx - A.Vx) * Nx + (B.Vy - A.Vy) * Ny + (B.Vz - A.Vz) * Nz;
			double KEff = Bm.K;
			double DEff = Bm.D;
			if (Bm.YieldM > 0.0 && RelVel > 0.0 && Bm.DeformRatio > 0.0) DEff *= 1.65;

			if (Bm.bIsStrut)
			{
				if (Dist < Bm.BumpStopLen)
				{
					KEff = Bm.K * 6.5;
					DEff = Bm.D * 2.2;
					if (RelVel < -2.2 && SpeedKmh > 35.0 && FMath::FRand() < 0.08f && ImpactEvents.Num() < 18)
					{
						FImpactEvent Ev;
						Ev.X = A.X; Ev.Y = FMath::Max(0.04, A.Y - A.Radius + 0.03); Ev.Z = A.Z;
						Ev.Intensity = ClampD(-RelVel / 6.5, 0.45, 1.0);
						Ev.Kind = TEXT("scrape");
						ImpactEvents.Add(Ev);
					}
				}
				else if (Dist > Bm.DroopStopLen)
				{
					KEff = Bm.K * 4.5;
					DEff = Bm.D * 1.8;
				}
			}

			if (bDamageEnabled && !Bm.bIsStrut && Bm.YieldM <= 0.0 && Strain > Bm.DeformThreshold)
			{
				const double Excess = Strain - Bm.DeformThreshold;
				const double Sign = Stretch >= 0.0 ? 1.0 : -1.0;
				const double TargetRest = Bm.RestLen + Sign * Excess * Bm.OrigLen * Bm.PlasticRate * 0.25;
				Bm.RestLen = ClampD(TargetRest, Bm.OrigLen * Bm.MinLenRatio, Bm.OrigLen * Bm.MaxLenRatio);
				Bm.DeformRatio = FMath::Min(1.0, FMath::Abs(Bm.OrigLen - Bm.RestLen) / (Bm.OrigLen * (1.0 - Bm.MinLenRatio)));
				A.DamageAccum = FMath::Max(A.DamageAccum, Bm.DeformRatio);
				B.DamageAccum = FMath::Max(B.DamageAccum, Bm.DeformRatio);
				const double NewStretch = Dist - Bm.RestLen;
				Energy.Plastic += 0.5 * Bm.K * (Stretch * Stretch - NewStretch * NewStretch);
				if (Bm.PanelAxis != EPanelAxis::None) RecordShortening(Bm, A, B);
				DEff *= 1.65;
			}

			const bool bTensionOnly = (Bm.YieldM > 0.0) || (Bm.Type == EBeamType::Mount);
			const double Extension = (Dist - Bm.OrigLen) / EffOrigLen;
			const double FailureStrain = (Bm.Type == EBeamType::Mount) ? FMath::Max(Extension, Strain) : Strain;
			const double Plastic = (Bm.RestLen - Bm.OrigLen) / Bm.OrigLen;
			const bool bSplit = (Bm.Type == EBeamType::Panel) && (Plastic > 0.39 || Plastic < -0.40);

			if (bDamageEnabled && (bSplit || ((!bTensionOnly || Stretch > 0.0) && FailureStrain > Bm.BreakThreshold)))
			{
				if (Bm.Type == EBeamType::Panel)
				{
					FSoftPart& Part = Parts[static_cast<int32>(A.PartId)];
					const double W = ClampD(0.5 + (B.DamageAccum - A.DamageAccum) * 0.25, 0.25, 0.75);
					FPanelFracture Fr;
					Fr.A = Bm.A; Fr.B = Bm.B;
					Fr.X = A.Lx + (B.Lx - A.Lx) * W;
					Fr.Y = A.Ly + (B.Ly - A.Ly) * W;
					Fr.Z = A.Lz + (B.Lz - A.Lz) * W;
					Fr.Dx = (B.Lx - A.Lx) / Bm.OrigLen;
					Fr.Dy = (B.Ly - A.Ly) / Bm.OrigLen;
					Fr.Dz = (B.Lz - A.Lz) / Bm.OrigLen;
					Fr.Time = ElapsedTime;
					Part.Fractures.Add(Fr);
				}
				Energy.Fracture += StoredBeamEnergy(Bm, Dist);
				Bm.bBroken = true;
				Bm.Stress = 1.0;
				continue;
			}

			Bm.LastForce = KEff * (Dist - Bm.RestLen);
			const double Drag = DEff * RelVel;
			A.DampX += Nx * Drag; A.DampY += Ny * Drag; A.DampZ += Nz * Drag;
			B.DampX -= Nx * Drag; B.DampY -= Ny * Drag; B.DampZ -= Nz * Drag;

			const double ForceMag = ClampD(Bm.LastForce + Drag, -650000.0, 650000.0);
			Bm.Stress = ClampD(Strain / FMath::Max(0.05, Bm.BreakThreshold * 0.75), 0.0, 1.0);

			const double Fx = Nx * ForceMag;
			const double Fy = Ny * ForceMag;
			const double Fz = Nz * ForceMag;
			A.Fx += Fx; A.Fy += Fy; A.Fz += Fz;
			B.Fx -= Fx; B.Fy -= Fy; B.Fz -= Fz;
		}

		for (FSoftNode& N : Nodes)
		{
			N.BaseX = N.Fx; N.BaseY = N.Fy; N.BaseZ = N.Fz;
		}
		ApplyAntiRollBar(0, 1, 16000.0);
		ApplyAntiRollBar(2, 3, 12000.0);
		ApplyInternalRigidCollisions();
		const int32 Contacts = ResolvePanels(Nodes, Beams, ContactPairs);
		CrashMetrics.PeakContacts = FMath::Max(CrashMetrics.PeakContacts, Contacts);

		for (FSoftNode& N : Nodes)
		{
			N.GuardX = N.Fx - N.BaseX;
			N.GuardY = N.Fy - N.BaseY;
			N.GuardZ = N.Fz - N.BaseZ;
		}

		ApplyWheelTireForces(World, InThrottle, InBrake, Dt);

		for (int32 I = 0; I < NCount; ++I)
		{
			FSoftNode& N = Nodes[I];
			const FWorldBox* Sup = N.Support;
			const bool bOnWall = Sup && N.Vz == 0.0 && N.Fz > 0.0 &&
				FMath::Abs(N.Z + N.Radius - Sup->ZMin) < 1e-8 &&
				N.X >= Sup->XMin && N.X <= Sup->XMax && N.Y >= Sup->YMin && N.Y <= Sup->YMax;
			if (!bOnWall) N.Support = nullptr;
			N.bCompacted = !bOnWall && N.Vz == 0.0 && N.Fz > 0.0 && World.bHasHoneycomb && World.Honeycomb.Supports(N);
			if (N.bCompacted) N.Fz = 0.0;

			if (N.Vy == 0.0 && N.Fy < 0.0 && FMath::Abs(N.Y - N.Radius) < 1e-8 && World.GetGroundHeight(N.X, N.Z) == 0.0)
			{
				N.Fy = 0.0;
			}

			if (bOnWall)
			{
				const double Imp = N.Fz * N.InvMass * Dt;
				if (N.bIsWheel && N.WheelIndex >= 0)
				{
					StrikeWheel(Wheels[N.WheelIndex], N, Imp, FMath::Atan2(Basis.Forward.Z, Basis.Up.Z));
				}
				const double Slip = FMath::Sqrt(N.Vx * N.Vx + N.Vy * N.Vy);
				if (Slip > 0.0)
				{
					const double Scale = FMath::Max(0.0, 1.0 - 0.32 * Imp / Slip);
					Energy.Contact += 0.5 * N.Mass * Slip * Slip * (1.0 - Scale * Scale);
					N.Vx *= Scale;
					N.Vy *= Scale;
				}
				N.Fz = 0.0;
			}

			N.BeforeX = N.Vx; N.BeforeY = N.Vy; N.BeforeZ = N.Vz;
			N.WallDelta = 0.0;
			N.Vx += N.Fx * N.InvMass * Dt;
			N.Vy += N.Fy * N.InvMass * Dt;
			N.Vz += N.Fz * N.InvMass * Dt;

			N.LimitX = N.Vx; N.LimitY = N.Vy; N.LimitZ = N.Vz;
			const double Spd = FMath::Sqrt(N.Vx * N.Vx + N.Vy * N.Vy + N.Vz * N.Vz);
			if (Spd > 68.0)
			{
				const double Sc = 68.0 / Spd;
				N.Vx *= Sc; N.Vy *= Sc; N.Vz *= Sc;
			}
			N.FreeX = N.Vx; N.FreeY = N.Vy; N.FreeZ = N.Vz;
		}

		SelfContact.ResolveEdges(Nodes, Beams, Dt, CrashMetrics);

		for (int32 I = 0; I < NCount; ++I)
		{
			FSoftNode& N = Nodes[I];
			const double Mx = (N.BeforeX + N.Vx) * 0.5;
			const double My = (N.BeforeY + N.Vy) * 0.5;
			const double Mz = (N.BeforeZ + N.Vz) * 0.5;

			Energy.Damping -= Dt * (N.DampX * Mx + N.DampY * My + N.DampZ * Mz);
			Energy.Guards -= Dt * (N.GuardX * Mx + N.GuardY * My + N.GuardZ * Mz);
			Energy.External += Dt * ((N.DragX + N.Fx - N.BaseX - N.GuardX) * Mx + (N.DragZ + N.Fz - N.BaseZ - N.GuardZ) * Mz);
			Energy.Limit += N.Mass * ((N.LimitX - N.FreeX) * Mx + (N.LimitY - N.FreeY) * My + (N.LimitZ - N.FreeZ) * Mz);
			Energy.SelfContact -= N.Mass * ((N.Vx - N.FreeX) * Mx + (N.Vy - N.FreeY) * My + (N.Vz - N.FreeZ - N.WallDelta) * Mz);
			Energy.Contact -= N.Mass * N.WallDelta * Mz;

			N.X += N.Vx * Dt;
			N.Y += N.Vy * Dt;
			N.Z += N.Vz * Dt;

			Energy.Integration += Dt * ((N.Vx - Mx) * (N.BaseX - N.DragX - N.DampX)
				+ (N.Vy - My) * (N.BaseY - N.DampY)
				+ (N.Vz - Mz) * (N.BaseZ - N.DragZ - N.DampZ));

			const double RawX = N.X, RawY = N.Y, RawZ = N.Z;
			const double GroundH = World.GetGroundHeight(N.X, N.Z);
			const double MinY = GroundH + N.Radius;
			if (N.Y <= MinY)
			{
				const double BeforeGround = KineticEnergy(N);
				const double Pen = MinY - N.Y;
				const FVector Slope = World.GetGroundNormal(N.X, N.Z);
				N.X += Slope.X * Pen;
				N.Y += Slope.Y * Pen;
				N.Z += Slope.Z * Pen;

				const double Vn = N.Vx * Slope.X + N.Vy * Slope.Y + N.Vz * Slope.Z;
				if (Vn < 0.0)
				{
					const double ImpactSpd = -Vn;
					if (N.bIsWheel && ImpactSpd > 3.0) StrikeWheel(Wheels[N.WheelIndex], N, ImpactSpd, UE_DOUBLE_PI);
					const double Restit = (ImpactSpd < 1.0) ? 0.0 : (N.bIsWheel ? 0.12 : 0.06);
					N.Vx -= (1.0 + Restit) * Vn * Slope.X;
					N.Vy -= (1.0 + Restit) * Vn * Slope.Y;
					N.Vz -= (1.0 + Restit) * Vn * Slope.Z;

					if (!N.bIsWheel)
					{
						const double VDot = N.Vx * Slope.X + N.Vy * Slope.Y + N.Vz * Slope.Z;
						const double VtX = N.Vx - VDot * Slope.X;
						const double VtZ = N.Vz - VDot * Slope.Z;
						const double Drag = FMath::Exp(-9.5 * Dt);
						N.Vx = (N.Vx - VtX) + VtX * Drag;
						N.Vz = (N.Vz - VtZ) + VtZ * Drag;

						const double ScrapeSpd = FMath::Sqrt(VtX * VtX + VtZ * VtZ);
						if ((ScrapeSpd > 5.5 && ImpactSpd > 1.8) || ImpactSpd > 4.0)
						{
							N.ContactIntensity = FMath::Min(1.0, ScrapeSpd * 0.04 + ImpactSpd * 0.11);
							if (bMajorCrashDetected || ImpactSpd > 2.8)
							{
								N.ScrapeAccum = FMath::Min(1.0, N.ScrapeAccum + N.ContactIntensity * Dt * 7.5);
							}
							if (FMath::FRand() < 0.14f && ImpactEvents.Num() < 18)
							{
								FImpactEvent Ev;
								Ev.X = N.X; Ev.Y = GroundH + 0.04; Ev.Z = N.Z;
								Ev.Intensity = N.ContactIntensity;
								Ev.Kind = TEXT("scrape");
								ImpactEvents.Add(Ev);
							}
						}
					}
				}
				Energy.Ground += BeforeGround - KineticEnergy(N);
				N.bGroundContact = true;
			}

			const double PreX = N.Vx, PreY = N.Vy, PreZ = N.Vz;
			const FCollisionHit Hit = World.ResolveNodeCollision(N, Dt);
			N.bBlockedFront = (N.Support != nullptr) || N.bCompacted || (Hit.bHit && Hit.Kind == TEXT("honeycomb"));
			if (Hit.bHit)
			{
				const double ImpactSpd = Hit.ImpactSpeed;
				const double Loss = 0.5 * N.Mass * (PreX * PreX + PreY * PreY + PreZ * PreZ) - KineticEnergy(N);
				Energy.Contact += Loss - Hit.CrushJ;
				Energy.Barrier += Hit.CrushJ;
				if (World.bHasHoneycomb) Energy.Stroke = World.Honeycomb.MaxStroke;

				if (N.bIsWheel && N.WheelIndex >= 0)
				{
					const double X = Hit.X - N.X, Y = Hit.Y - N.Y, Z = Hit.Z - N.Z;
					const double Angle = FMath::Atan2(
						X * Basis.Forward.X + Y * Basis.Forward.Y + Z * Basis.Forward.Z,
						X * Basis.Up.X + Y * Basis.Up.Y + Z * Basis.Up.Z);
					const double Dv = FMath::Sqrt(FMath::Square(N.Vx - PreX) + FMath::Square(N.Vy - PreY) + FMath::Square(N.Vz - PreZ));
					StrikeWheel(Wheels[N.WheelIndex], N, Dv, Angle);
				}

				if (ImpactSpd > 2.2)
				{
					if (!bMajorCrashDetected && (!FirstContact.bValid || ElapsedTime - FirstContact.Time > 0.2))
					{
						bHasCruiseTarget = false;
						FirstContact.bValid = true;
						FirstContact.Time = ElapsedTime;
						FirstContact.SpeedKmh = SpeedKmh;
						FirstContact.Kind = Hit.Kind;
					}
					N.ContactIntensity = FMath::Min(1.0, ImpactSpd / 20.0);
					N.ScrapeAccum = FMath::Min(1.0, N.ScrapeAccum + ClampD(ImpactSpd / 24.0, 0.08, 0.65));
					if (ImpactSpd > 3.5 && ImpactEvents.Num() < 24)
					{
						FImpactEvent Ev;
						Ev.X = Hit.X; Ev.Y = Hit.Y; Ev.Z = Hit.Z;
						Ev.Lx = N.Lx; Ev.Ly = N.Ly; Ev.Lz = N.Lz;
						Ev.Intensity = ClampD(ImpactSpd / 22.0, 0.15, 1.0);
						Ev.Kind = Hit.Kind.IsNone() ? FName(TEXT("impact")) : Hit.Kind;
						ImpactEvents.Add(Ev);
					}
				}
			}

			Energy.Projection += (N.X - RawX) * (N.BaseX - N.DragX - N.DampX)
				+ (N.Y - RawY) * (N.BaseY - N.DampY)
				+ (N.Z - RawZ) * (N.BaseZ - N.DragZ - N.DampZ);
		}

		SelfContact.CorrectEdges(Nodes, Energy);
		if (FirstContact.bValid)
		{
			if (!Pulse.bInitialized) Pulse.Initialize(Nodes, NodeMap, Basis);
			Pulse.Sample(Nodes);
		}
	}

	void FKineticSoftBodyCar::ApplyInternalRigidCollisions()
	{
		FSoftNode& EngFL = Nodes[NodeMap[TEXT("eng_fl")]];
		FSoftNode& EngFR = Nodes[NodeMap[TEXT("eng_fr")]];
		FSoftNode& EngRL = Nodes[NodeMap[TEXT("eng_rl")]];
		FSoftNode& EngRR = Nodes[NodeMap[TEXT("eng_rr")]];
		FSoftNode& EngTop = Nodes[NodeMap[TEXT("engine")]];

		const FName FrontNames[14] = {
			TEXT("f0_bl"), TEXT("f0_bm"), TEXT("f0_br"), TEXT("f0_tl"), TEXT("f0_tm"), TEXT("f0_tr"),
			TEXT("f05_bl"), TEXT("f05_bm"), TEXT("f05_br"), TEXT("f05_tl"), TEXT("f05_tm"), TEXT("f05_tr"),
			TEXT("fb_0_2"), TEXT("fb_1_2")
		};
		FSoftNode* EngCore[3] = { &EngFL, &EngFR, &EngTop };
		constexpr double MinEngDist = 0.32;
		for (int32 I = 0; I < 14; ++I)
		{
			FSoftNode& A = Nodes[NodeMap[FrontNames[I]]];
			for (int32 J = 0; J < 3; ++J)
			{
				FSoftNode& B = *EngCore[J];
				const double Dx = A.X - B.X, Dy = A.Y - B.Y, Dz = A.Z - B.Z;
				const double DSq = Dx * Dx + Dy * Dy + Dz * Dz;
				if (DSq < MinEngDist * MinEngDist && DSq > 1e-6)
				{
					const double D = FMath::Sqrt(DSq);
					const double Push = FMath::Min(280000.0, (MinEngDist - D) * 440000.0) / D;
					A.Fx += Dx * Push; A.Fy += Dy * Push; A.Fz += Dz * Push;
					B.Fx -= Dx * Push; B.Fy -= Dy * Push; B.Fz -= Dz * Push;
				}
			}
		}

		// Hood vs V8 top
		const FName HoodNames[4] = { TEXT("hd_0_1"), TEXT("hd_1_0"), TEXT("hd_1_1"), TEXT("hd_1_2") };
		constexpr double MinHoodDist = 0.24;
		for (int32 I = 0; I < 4; ++I)
		{
			FSoftNode& Hn = Nodes[NodeMap[HoodNames[I]]];
			const double Dx = Hn.X - EngTop.X, Dy = Hn.Y - EngTop.Y, Dz = Hn.Z - EngTop.Z;
			const double DSq = Dx * Dx + Dy * Dy + Dz * Dz;
			if (DSq < MinHoodDist * MinHoodDist && DSq > 1e-6)
			{
				const double D = FMath::Sqrt(DSq);
				const double Pen = MinHoodDist - D;
				const double Nx = Dx / D, Ny = FMath::Max(0.45, Dy / D), Nz = Dz / D;
				const double NL = FMath::Max(1e-9, FMath::Sqrt(Nx * Nx + Ny * Ny + Nz * Nz));
				const double Push = FMath::Min(120000.0, Pen * 260000.0) / NL;
				Hn.Fx += Nx * Push; Hn.Fy += Ny * Push; Hn.Fz += Nz * Push;
				EngTop.Fx -= Nx * Push; EngTop.Fy -= Ny * Push; EngTop.Fz -= Nz * Push;
			}
		}

		// Firewall vs V8 rear
		FSoftNode* FwNodes[2] = { &Nodes[NodeMap[TEXT("c0_bm")]], &Nodes[NodeMap[TEXT("c0_mm")]] };
		FSoftNode* EngRear[2] = { &EngRL, &EngRR };
		for (int32 I = 0; I < 2; ++I)
		{
			FSoftNode& Fw = *FwNodes[I];
			for (int32 J = 0; J < 2; ++J)
			{
				FSoftNode& Er = *EngRear[J];
				const double Dx = Fw.X - Er.X, Dy = Fw.Y - Er.Y, Dz = Fw.Z - Er.Z;
				const double DSq = Dx * Dx + Dy * Dy + Dz * Dz;
				if (DSq < 0.34 * 0.34 && DSq > 1e-6)
				{
					const double D = FMath::Sqrt(DSq);
					const double Push = FMath::Min(300000.0, (0.34 - D) * 450000.0) / D;
					Fw.Fx += Dx * Push; Fw.Fy += Dy * Push; Fw.Fz += Dz * Push;
					Er.Fx -= Dx * Push; Er.Fy -= Dy * Push; Er.Fz -= Dz * Push;
				}
			}
		}

		// Wheel guards
		auto GuardWheel = [this](int32 WIdx, double MinD, std::initializer_list<FName> Blockers)
		{
			if (Wheels[WIdx].bDetached) return;
			FSoftNode& Wn = Nodes[Wheels[WIdx].NodeIndex];
			for (FName BlkId : Blockers)
			{
				FSoftNode& Blk = Nodes[NodeMap[BlkId]];
				const double Dx = Wn.X - Blk.X, Dy = Wn.Y - Blk.Y, Dz = Wn.Z - Blk.Z;
				const double DSq = Dx * Dx + Dy * Dy + Dz * Dz;
				if (DSq < MinD * MinD && DSq > 1e-6)
				{
					const double D = FMath::Sqrt(DSq);
					const double Push = FMath::Min(320000.0, (MinD - D) * 480000.0) / D;
					Wn.Fx += Dx * Push; Wn.Fy += Dy * Push; Wn.Fz += Dz * Push;
					Blk.Fx -= Dx * Push; Blk.Fy -= Dy * Push; Blk.Fz -= Dz * Push;
				}
			}
		};
		GuardWheel(0, 0.62, { TEXT("eng_fl"), TEXT("eng_rl"), TEXT("c0_bl"), TEXT("c0_ml"), TEXT("f1_bm") });
		GuardWheel(1, 0.62, { TEXT("eng_fr"), TEXT("eng_rr"), TEXT("c0_br"), TEXT("c0_mr"), TEXT("f1_bm") });
		GuardWheel(2, 0.54, { TEXT("c1_bl"), TEXT("r0_bm") });
		GuardWheel(3, 0.54, { TEXT("c1_br"), TEXT("r0_bm") });
	}

	void FKineticSoftBodyCar::ApplyAntiRollBar(int32 IdxL, int32 IdxR, double KArb)
	{
		const FSoftWheel& WL = Wheels[IdxL];
		const FSoftWheel& WR = Wheels[IdxR];
		if (WL.bDetached || WR.bDetached || Beams[WL.StrutBeamIndex].bBroken || Beams[WR.StrutBeamIndex].bBroken) return;

		FSoftNode& NL = Nodes[WL.NodeIndex];
		FSoftNode& TL = Nodes[WL.TowerNodeIndex];
		FSoftNode& NR = Nodes[WR.NodeIndex];
		FSoftNode& TR = Nodes[WR.TowerNodeIndex];

		const double LenL = FMath::Sqrt(FMath::Square(TL.X - NL.X) + FMath::Square(TL.Y - NL.Y) + FMath::Square(TL.Z - NL.Z));
		const double LenR = FMath::Sqrt(FMath::Square(TR.X - NR.X) + FMath::Square(TR.Y - NR.Y) + FMath::Square(TR.Z - NR.Z));
		const double F = ClampD((LenL - LenR) * KArb, -13500.0, 13500.0);

		TL.Fy -= F; NL.Fy += F;
		TR.Fy += F; NR.Fy -= F;
	}

	void FKineticSoftBodyCar::ApplyWheelTireForces(const FKineticPhysicsWorld& World, double InThrottle, double InBrake, double Dt)
	{
		const FVector& Fwd = Basis.Forward;
		const FVector& Left = Basis.Left;
		const double FwdSpeed = Basis.Vel.X * Fwd.X + Basis.Vel.Z * Fwd.Z;
		const double EngineHealth = bEngineAlive ? ClampD(GetZoneIntegrity(EZoneType::Front) * 1.15, 0.15, 1.0) : 0.0;

		double ReverseDrive = 0.0;
		double ServiceBrake = InBrake;
		if (InBrake > 0.1 && FwdSpeed < 0.8 && InThrottle < 0.05)
		{
			ReverseDrive = InBrake;
			ServiceBrake = 0.0;
		}

		const double PeakTractive = 9400.0 * EngineHealth;
		const double SpeedFalloff = ClampD(1.0 - FMath::Abs(FwdSpeed) / 68.0, 0.22, 1.0);
		const double DriveForceTotal = (InThrottle * PeakTractive * SpeedFalloff) - (ReverseDrive * 4600.0 * EngineHealth);

		constexpr double Wheelbase = 2.84;
		const double DesiredYawRate = (FwdSpeed * FMath::Tan(SteerAngle)) / Wheelbase;
		const double YawError = Basis.YawRate - DesiredYawRate;

		FSurfaceInfo WorstSurface;

		for (int32 I = 0; I < 4; ++I)
		{
			FSoftWheel& W = Wheels[I];
			FSoftNode& Wn = Nodes[W.NodeIndex];
			const FSoftNode& Tn = Nodes[W.TowerNodeIndex];
			const FSoftBeam& Strut = Beams[W.StrutBeamIndex];

			if (W.bDetached)
			{
				W.bGrounded = Wn.bGroundContact;
				W.NormalLoad = W.Compression = W.GripUsage = W.SkidIntensity = W.WaterIntensity = 0.0;
				continue;
			}

			const double StrutLen = FMath::Sqrt(FMath::Square(Tn.X - Wn.X) + FMath::Square(Tn.Y - Wn.Y) + FMath::Square(Tn.Z - Wn.Z));
			const double CompMeters = ClampD(Strut.RestLen - StrutLen, 0.0, 0.35);
			W.Compression = ClampD((W.RideStrutLen - StrutLen + 0.10) / 0.22, 0.0, 1.0);

			const double GroundH = World.GetGroundHeight(Wn.X, Wn.Z);
			const bool bGrounded = Wn.Y <= GroundH + Wn.Radius + 0.045;
			W.bGrounded = bGrounded;

			if (!bGrounded)
			{
				W.NormalLoad = W.GripUsage = W.SkidIntensity = W.WaterIntensity = 0.0;
				W.bAquaplaning = false;
				W.SpinAngle += W.AngularVel * Dt;
				W.AngularVel *= FMath::Exp(-1.5 * Dt);
				continue;
			}

			const double RelStrutVy = Tn.Vy - Wn.Vy;
			const double NormalLoad = Strut.bBroken ? (Wn.Mass * GRAVITY) : ClampD(CompMeters * Strut.K - RelStrutVy * Strut.D * 0.45, 400.0, 14000.0);
			W.NormalLoad = NormalLoad;

			const FSurfaceInfo Surf = World.GetSurfaceAt(Wn.X, Wn.Z);
			W.Surface = Surf;
			if (Surf.Mu < WorstSurface.Mu) WorstSurface = Surf;

			double Mu = Surf.Mu;
			if (bWornTires)
			{
				if (Surf.Type == ESurfaceType::Wet) Mu *= 0.78;
				else if (Surf.Type == ESurfaceType::Water) Mu *= 0.65;
				else if (Surf.Type == ESurfaceType::Dry) Mu *= 0.96;
			}

			W.bAquaplaning = false;
			W.WaterIntensity = 0.0;
			const double HorizSpd = FMath::Sqrt(Wn.Vx * Wn.Vx + Wn.Vz * Wn.Vz);
			if (Surf.Type == ESurfaceType::Water)
			{
				const double VKmh = HorizSpd * 3.6;
				const double HydroSpeed = bWornTires ? 50.0 : 82.0;
				W.WaterIntensity = ClampD(VKmh / 65.0, 0.0, 1.0);
				if (VKmh > HydroSpeed * 0.84)
				{
					const double HydroFactor = ClampD((VKmh - HydroSpeed * 0.84) / (HydroSpeed * 0.34), 0.0, 1.0);
					Mu = Mu * (1.0 - HydroFactor * 0.86) + 0.06 * HydroFactor;
					if (HydroFactor > 0.25)
					{
						W.bAquaplaning = true;
						bAquaplaningActive = true;
						Wn.Fx += FMath::Sin(ElapsedTime * 11.0 + static_cast<double>(I) * 2.1) * 420.0 * HydroFactor;
					}
				}
			}
			else if (Surf.Type == ESurfaceType::Wet)
			{
				W.WaterIntensity = ClampD((HorizSpd * 3.6) / 110.0, 0.0, 0.55);
			}

			double WheelSteer = W.Toe;
			if (W.bIsFront)
			{
				const double Ack = (W.Side * SteerAngle > 0.0) ? 1.07 : 0.94;
				WheelSteer = SteerAngle * Ack + W.Toe;
			}
			W.SteerAngle = WheelSteer;

			const double CosS = FMath::Cos(WheelSteer);
			const double SinS = FMath::Sin(WheelSteer);
			const double WFwdX = Fwd.X * CosS + Left.X * SinS;
			const double WFwdZ = Fwd.Z * CosS + Left.Z * SinS;
			const double WLeftX = Left.X * CosS - Fwd.X * SinS;
			const double WLeftZ = Left.Z * CosS - Fwd.Z * SinS;

			const double VLong = Wn.Vx * WFwdX + Wn.Vz * WFwdZ;
			const double VLat = Wn.Vx * WLeftX + Wn.Vz * WLeftZ;
			const double MaxFriction = Mu * NormalLoad * (0.46 + 0.54 * W.Pressure) * (1.0 - 0.3 * FMath::Abs(W.CamberBend));

			double FLongDes = 0.0;
			if (!W.bIsFront) FLongDes += DriveForceTotal * 0.5;
			const double SignVL = VLong > 0.0 ? 1.0 : (VLong < 0.0 ? -1.0 : 0.0);
			FLongDes -= SignVL * FMath::Min(FMath::Abs(VLong) * 90.0, 85.0 + (Surf.Type == ESurfaceType::Gravel ? 280.0 : 0.0));
			FLongDes -= SignVL * (1.0 - W.Pressure) * FMath::Min(0.09 * NormalLoad, FMath::Abs(VLong) * 280.0);

			bool bWheelLocked = false;
			const double BrakeShare = W.bIsFront ? 0.64 : 0.36;
			double BrakeCmd = ServiceBrake * 17500.0 * BrakeShare;
			if (!W.bIsFront && bHandbrake) BrakeCmd = FMath::Max(BrakeCmd, 10500.0);

			if (BrakeCmd > 10.0 && FMath::Abs(VLong) > 0.15)
			{
				const double RawBrakeDir = -SignVL;
				if (BrakeCmd > MaxFriction * 0.92)
				{
					if (bAbsEnabled && !(bHandbrake && !W.bIsFront))
					{
						const double AbsPulse = 0.82 + 0.10 * FMath::Sin(ElapsedTime * 75.0 + static_cast<double>(I));
						BrakeCmd = MaxFriction * AbsPulse;
						bAbsActive = true;
					}
					else
					{
						bWheelLocked = true;
						BrakeCmd = MaxFriction * 0.84;
					}
				}
				FLongDes += RawBrakeDir * BrakeCmd;
			}
			else if (BrakeCmd > 10.0 && FMath::Abs(VLong) <= 0.15)
			{
				FLongDes -= VLong * 3800.0;
			}

			if (bEspEnabled && FMath::Abs(FwdSpeed) > 6.0 && FMath::Abs(YawError) > 0.24 && !W.bAquaplaning)
			{
				const bool bCounterWheel = (YawError > 0.0 && W.Side < 0.0) || (YawError < 0.0 && W.Side > 0.0);
				if (bCounterWheel)
				{
					const double EspForce = ClampD(FMath::Abs(YawError) * 3400.0, 0.0, MaxFriction * 0.58);
					FLongDes -= (VLong >= 0.0 ? 1.0 : -1.0) * EspForce;
					bEspActive = true;
				}
			}

			double FLatDes = 0.0;
			if (!bWheelLocked)
			{
				const double SpeedDenom = FMath::Max(2.6, FMath::Abs(VLong));
				const double SlipAngle = FMath::Atan2(VLat, SpeedDenom);
				W.SlipAngle = SlipAngle;
				const double Pacejka = FMath::Sin(1.45 * FMath::Atan(SlipAngle / 0.19));
				FLatDes = -Pacejka * MaxFriction * 1.06;
				if (FMath::Abs(VLong) < 2.5)
				{
					FLatDes = ClampD(-VLat * 4800.0, -MaxFriction, MaxFriction);
				}
			}
			else if (HorizSpd > 0.2)
			{
				FLongDes = -(Wn.Vx * WFwdX + Wn.Vz * WFwdZ) / HorizSpd * MaxFriction * 0.84;
				FLatDes = -(Wn.Vx * WLeftX + Wn.Vz * WLeftZ) / HorizSpd * MaxFriction * 0.84;
			}

			const double TotalMag = FMath::Sqrt(FLongDes * FLongDes + FLatDes * FLatDes);
			double FLong = FLongDes, FLat = FLatDes;
			double SlipExcess = 0.0;
			if (TotalMag > MaxFriction && TotalMag > 1e-9)
			{
				const double Scale = MaxFriction / TotalMag;
				FLong *= Scale;
				FLat *= Scale;
				SlipExcess = ClampD((TotalMag / FMath::Max(1.0, MaxFriction)) - 0.85, 0.0, 1.0);
			}
			if (bWheelLocked && FMath::Abs(VLong) > 2.5) SlipExcess = FMath::Max(SlipExcess, 0.9);

			W.GripUsage = MaxFriction > 1.0 ? ClampD(TotalMag / MaxFriction, 0.0, 1.4) : 0.0;
			W.SkidIntensity = (Surf.Type == ESurfaceType::Dry || Surf.Type == ESurfaceType::Gravel)
				? ClampD(SlipExcess * ClampD(HorizSpd / 6.0, 0.0, 1.0), 0.0, 1.0)
				: 0.0;

			Wn.Fx += WFwdX * FLong + WLeftX * FLat;
			Wn.Fz += WFwdZ * FLong + WLeftZ * FLat;

			W.AngularVel = bWheelLocked ? 0.0 : (VLong / W.Radius);
			W.SpinAngle += W.AngularVel * Dt;

			if (ServiceBrake > 0.25 && FMath::Abs(VLong) > 6.0)
			{
				const double HeatRate = (W.bIsFront ? 0.52 : 0.32) * ServiceBrake * (FMath::Abs(VLong) / 25.0);
				W.BrakeHeat = ClampD(W.BrakeHeat + HeatRate * Dt, 0.0, 1.0);
			}
			else
			{
				W.BrakeHeat = FMath::Max(0.0, W.BrakeHeat - (0.14 + FMath::Abs(VLong) * 0.008) * Dt);
			}
		}

		CurrentSurface = WorstSurface;
	}

	void FKineticSoftBodyCar::UpdateBasis(double Dt)
	{
		const FSoftNode& C0L = Nodes[NodeMap[TEXT("c0_bl")]];
		const FSoftNode& C0R = Nodes[NodeMap[TEXT("c0_br")]];
		const FSoftNode& C1L = Nodes[NodeMap[TEXT("c1_bl")]];
		const FSoftNode& C1R = Nodes[NodeMap[TEXT("c1_br")]];
		const FSoftNode& R0L = Nodes[NodeMap[TEXT("r0_bl")]];
		const FSoftNode& R0R = Nodes[NodeMap[TEXT("r0_br")]];
		const FSoftNode& TopL = Nodes[NodeMap[TEXT("c1_rl")]];
		const FSoftNode& TopR = Nodes[NodeMap[TEXT("c1_rr")]];

		const double Cx = (C0L.X + C0R.X + C1L.X + C1R.X) * 0.25;
		const double Cy = (C0L.Y + C0R.Y + C1L.Y + C1R.Y) * 0.25;
		const double Cz = (C0L.Z + C0R.Z + C1L.Z + C1R.Z) * 0.25;

		double Fx = ((C0L.X + C0R.X) - (R0L.X + R0R.X)) * 0.5;
		double Fy = ((C0L.Y + C0R.Y) - (R0L.Y + R0R.Y)) * 0.5;
		double Fz = ((C0L.Z + C0R.Z) - (R0L.Z + R0R.Z)) * 0.5;
		const double FLen = FMath::Max(1e-9, FMath::Sqrt(Fx * Fx + Fy * Fy + Fz * Fz));
		Fx /= FLen; Fy /= FLen; Fz /= FLen;

		double Lx = ((C0L.X + C1L.X) - (C0R.X + C1R.X)) * 0.5;
		double Ly = ((C0L.Y + C1L.Y) - (C0R.Y + C1R.Y)) * 0.5;
		double Lz = ((C0L.Z + C1L.Z) - (C0R.Z + C1R.Z)) * 0.5;
		const double LLen = FMath::Max(1e-9, FMath::Sqrt(Lx * Lx + Ly * Ly + Lz * Lz));
		Lx /= LLen; Ly /= LLen; Lz /= LLen;

		double Ux = Fy * Lz - Fz * Ly;
		double Uy = Fz * Lx - Fx * Lz;
		double Uz = Fx * Ly - Fy * Lx;
		const double ULen = FMath::Max(1e-9, FMath::Sqrt(Ux * Ux + Uy * Uy + Uz * Uz));
		Ux /= ULen; Uy /= ULen; Uz /= ULen;

		Lx = Uy * Fz - Uz * Fy;
		Ly = Uz * Fx - Ux * Fz;
		Lz = Ux * Fy - Uy * Fx;

		const double RefZ = C0L.Lz - R0L.Lz;
		const double RefY = C0L.Ly - R0L.Ly;
		const double RefLen = FMath::Sqrt(RefZ * RefZ + RefY * RefY);
		const double Cos = RefZ / RefLen;
		const double Sin = RefY / RefLen;
		const double FwdX = Cos * Fx - Sin * Ux;
		const double FwdY = Cos * Fy - Sin * Uy;
		const double FwdZ = Cos * Fz - Sin * Uz;
		Ux = Sin * Fx + Cos * Ux;
		Uy = Sin * Fy + Cos * Uy;
		Uz = Sin * Fz + Cos * Uz;
		Fx = FwdX; Fy = FwdY; Fz = FwdZ;

		const double Vx = (C0L.Vx + C0R.Vx + C1L.Vx + C1R.Vx) * 0.25;
		const double Vy = (C0L.Vy + C0R.Vy + C1L.Vy + C1R.Vy) * 0.25;
		const double Vz = (C0L.Vz + C0R.Vz + C1L.Vz + C1R.Vz) * 0.25;

		const double Fvx = (C0L.Vx + C0R.Vx) * 0.5 - (R0L.Vx + R0R.Vx) * 0.5;
		const double Fvz = (C0L.Vz + C0R.Vz) * 0.5 - (R0L.Vz + R0R.Vz) * 0.5;
		const double YawRate = (Fvx * Lx + Fvz * Lz) / 2.04;

		Basis.Pos = FVector(Cx, (Cy + (TopL.Y + TopR.Y) * 0.5) * 0.5, Cz);
		Basis.FloorPos = FVector(Cx, Cy, Cz);
		Basis.Forward = FVector(Fx, Fy, Fz);
		Basis.Left = FVector(Lx, Ly, Lz);
		Basis.Right = FVector(-Lx, -Ly, -Lz);
		Basis.Up = FVector(Ux, Uy, Uz);
		Basis.Vel = FVector(Vx, Vy, Vz);
		Basis.YawRate = YawRate;

		PitchDeg = FMath::RadiansToDegrees(FMath::Asin(ClampD(Fy, -1.0, 1.0)));
		RollDeg = FMath::RadiansToDegrees(FMath::Asin(ClampD(Ly, -1.0, 1.0)));
	}

	void FKineticSoftBodyCar::UpdateTelemetry(double Dt, double InThrottle)
	{
		const FVector& V = Basis.Vel;
		const double PrevSpdKmh = SpeedKmh;
		SpeedMs = V.Size();
		SpeedKmh = SpeedMs * 3.6;

		const double SafeDt = FMath::Max(0.004, Dt);
		const double Ax = (V.X - PrevCabinVel.X) / SafeDt;
		const double Ay = (V.Y - PrevCabinVel.Y) / SafeDt;
		const double Az = (V.Z - PrevCabinVel.Z) / SafeDt;
		PrevCabinVel = V;

		if (ElapsedTime > 0.25 || FirstContact.bValid)
		{
			const double RawG = FMath::Sqrt(Ax * Ax + Ay * Ay + Az * Az) / GRAVITY;
			const double Alpha = ClampD(Dt * 18.0, 0.0, 1.0);
			FilteredAccel.X += (Ax - FilteredAccel.X) * Alpha;
			FilteredAccel.Y += (Ay - FilteredAccel.Y) * Alpha;
			FilteredAccel.Z += (Az - FilteredAccel.Z) * Alpha;

			LongG = (FilteredAccel.X * Basis.Forward.X + FilteredAccel.Z * Basis.Forward.Z) / GRAVITY;
			LatG = (FilteredAccel.X * Basis.Left.X + FilteredAccel.Z * Basis.Left.Z) / GRAVITY;
			LiveG = FMath::Sqrt(LongG * LongG + LatG * LatG);

			if (RawG > PeakG) PeakG = RawG;

			if (!bMajorCrashDetected && RawG > 7.5 && PrevSpdKmh > 18.0)
			{
				bMajorCrashDetected = true;
				MajorCrashSpeedKmh = (FirstContact.bValid && ElapsedTime - FirstContact.Time <= 0.2) ? FirstContact.SpeedKmh : PrevSpdKmh;
				MajorCrashTime = ElapsedTime;
				bHasCruiseTarget = false;
			}
		}

		const double FwdSpd = V.X * Basis.Forward.X + V.Z * Basis.Forward.Z;
		const double AbsKmh = FMath::Abs(FwdSpd * 3.6);
		if (AbsKmh < 1.5 && InThrottle < 0.05)
		{
			Gear = TEXT("N");
			Rpm = 800.0 + InThrottle * 2500.0;
		}
		else if (FwdSpd < -0.5)
		{
			Gear = TEXT("R");
			Rpm = ClampD(1100.0 + AbsKmh * 95.0, 1000.0, 6200.0);
		}
		else
		{
			const double GearTops[9] = { 0, 36, 66, 98, 132, 168, 204, 240, 275 };
			int32 G = 8;
			for (int32 I = 1; I <= 8; ++I)
			{
				if (AbsKmh < GearTops[I]) { G = I; break; }
			}
			Gear = FString::FromInt(G);
			const double Low = GearTops[G - 1] * 0.72;
			const double High = GearTops[G];
			const double Frac = ClampD((AbsKmh - Low) / FMath::Max(10.0, High - Low), 0.0, 1.0);
			Rpm = ClampD(1400.0 + Frac * 5000.0 + InThrottle * 450.0, 900.0, 6800.0);
		}
	}

	void FKineticSoftBodyCar::UpdatePartStates()
	{
		for (int32 Pi = 1; Pi < static_cast<int32>(EPartId::Count); ++Pi)
		{
			const EPartId Key = static_cast<EPartId>(Pi);
			FSoftPart& Part = Parts[Pi];
			const int32 Total = Part.MountBeamIndices.Num();
			if (Total == 0) continue;

			int32 Broken = 0;
			bool bHasJoints = false, bRetained = false;
			double MaxDeform = 0.0;
			for (int32 BmIdx : Part.MountBeamIndices)
			{
				const FSoftBeam& Bm = Beams[BmIdx];
				if (Bm.Joint != EJointType::None)
				{
					bHasJoints = true;
					if (!Bm.bBroken) bRetained = true;
				}
				if (Bm.bBroken) ++Broken;
				MaxDeform = FMath::Max(MaxDeform, Bm.DeformRatio);
			}
			Part.Damage = FMath::Max(MaxDeform, static_cast<double>(Broken) / static_cast<double>(Total));

			const bool bIsWheelPart = (Key >= EPartId::WheelFL && Key <= EPartId::WheelRR);
			const double DetachRatio = bIsWheelPart ? 0.75 : 0.62;
			bool bAllowDetach = true;
			if (Key == EPartId::RearBumper)
			{
				double RearContact = 0.0;
				for (int32 NIdx : Part.NodeIndices) RearContact = FMath::Max(RearContact, Nodes[NIdx].ScrapeAccum);
				bAllowDetach = (RearContact > 0.05) || (GetZoneIntegrity(EZoneType::Rear) < 0.78);
			}

			if (!Part.bDetached && bAllowDetach && (bHasJoints ? !bRetained : (static_cast<double>(Broken) / Total >= DetachRatio)))
			{
				Part.bDetached = true;
				for (int32 BmIdx : Part.MountBeamIndices)
				{
					FSoftBeam& Bm = Beams[BmIdx];
					if (!Bm.bBroken)
					{
						Energy.Fracture += BeamEnergy(Nodes, Basis, Bm);
						Bm.bBroken = true;
					}
				}
				if (bIsWheelPart)
				{
					for (FSoftWheel& W : Wheels)
					{
						if (W.PartId == Key) W.bDetached = true;
					}
				}
			}
		}

		for (FSoftWheel& W : Wheels)
		{
			UpdateWheelDamage(W, Nodes[W.NodeIndex], Beams, TICK_DT);
		}

		const double FrontInt = GetZoneIntegrity(EZoneType::Front);
		const double CabinInt = GetZoneIntegrity(EZoneType::Cabin);
		const double RearInt = GetZoneIntegrity(EZoneType::Rear);

		if (!bWindshieldShattered && (CabinInt < 0.91 || FrontInt < 0.72 || PeakG > 21.0))
		{
			bWindshieldShattered = true;
			const double FL = Nodes[NodeMap[TEXT("f1_tl")]].DamageAccum;
			const double FR = Nodes[NodeMap[TEXT("f1_tr")]].DamageAccum;
			const double BiasX = (FMath::Abs(FL - FR) > 0.08) ? (FL > FR ? 0.38 : -0.38) : 0.18;
			WindshieldImpactLocal = FVector(BiasX, 0.96, 0.72);
			FImpactEvent Ev;
			Ev.X = Basis.Pos.X + Basis.Forward.X * 0.65;
			Ev.Y = Basis.Pos.Y + 0.52;
			Ev.Z = Basis.Pos.Z + Basis.Forward.Z * 0.65;
			Ev.Intensity = 0.85;
			Ev.Kind = TEXT("glass");
			ImpactEvents.Add(Ev);
		}

		if (!bSideGlassLeftShattered && (Parts[static_cast<int32>(EPartId::DoorFL)].Damage > 0.42 || Parts[static_cast<int32>(EPartId::DoorFL)].bDetached || (PeakG > 30.0 && FrontInt < 0.68)))
		{
			bSideGlassLeftShattered = true;
			FImpactEvent Ev;
			Ev.X = Basis.Pos.X + Basis.Left.X * 0.76; Ev.Y = Basis.Pos.Y + 0.48; Ev.Z = Basis.Pos.Z + Basis.Forward.Z * 0.05;
			Ev.Intensity = 1.0; Ev.Kind = TEXT("temperedGlass");
			ImpactEvents.Add(Ev);
		}
		if (!bSideGlassRightShattered && (Parts[static_cast<int32>(EPartId::DoorFR)].Damage > 0.42 || Parts[static_cast<int32>(EPartId::DoorFR)].bDetached || (PeakG > 36.0 && FrontInt < 0.60)))
		{
			bSideGlassRightShattered = true;
			FImpactEvent Ev;
			Ev.X = Basis.Pos.X - Basis.Left.X * 0.76; Ev.Y = Basis.Pos.Y + 0.48; Ev.Z = Basis.Pos.Z + Basis.Forward.Z * 0.05;
			Ev.Intensity = 1.0; Ev.Kind = TEXT("temperedGlass");
			ImpactEvents.Add(Ev);
		}

		if (!bRearGlassShattered && (RearInt < 0.82 || CabinInt < 0.83)) bRearGlassShattered = true;

		if (!bAirbagsDeployed && (PeakG > 18.0 || FrontInt < 0.74 || CabinInt < 0.90))
		{
			bAirbagsDeployed = true;
			AirbagDeployTime = ElapsedTime;
		}

		const double RadDmg = FMath::Max(
			Nodes[NodeMap[TEXT("f05_tm")]].DamageAccum,
			FMath::Max(Nodes[NodeMap[TEXT("f05_bm")]].DamageAccum, Nodes[NodeMap[TEXT("f0_tm")]].DamageAccum * 0.85));
		if (!bRadiatorDamaged && (FrontInt < 0.88 || RadDmg > 0.14 || PeakG > 14.0)) bRadiatorDamaged = true;
		if (bEngineAlive && (FrontInt < 0.65 || PeakG > 24.0)) bEngineAlive = false;
		if (!bHeadlightLeftBroken && (FrontInt < 0.80 || Parts[static_cast<int32>(EPartId::FrontBumper)].bDetached)) bHeadlightLeftBroken = true;
		if (!bHeadlightRightBroken && (FrontInt < 0.76 || Parts[static_cast<int32>(EPartId::FrontBumper)].bDetached)) bHeadlightRightBroken = true;
	}

	double FKineticSoftBodyCar::GetZoneIntegrity(EZoneType Zone) const
	{
		double Sum = 0.0;
		int32 Count = 0;
		for (const FSoftBeam& Bm : Beams)
		{
			if (Bm.Zone != Zone || Bm.Type == EBeamType::Mount || Bm.Type == EBeamType::Panel) continue;
			++Count;
			if (!Bm.bBroken) Sum += ClampD(1.0 - Bm.DeformRatio * 1.15, 0.0, 1.0);
		}
		return Count > 0 ? Sum / static_cast<double>(Count) : 1.0;
	}

	FBeamStats FKineticSoftBodyCar::GetBeamStats() const
	{
		FBeamStats Stats;
		Stats.Total = Beams.Num();
		for (const FSoftBeam& Bm : Beams)
		{
			if (Bm.bBroken) ++Stats.Broken;
			else if (Bm.DeformRatio > 0.05) ++Stats.Deformed;
			else ++Stats.Intact;
		}
		return Stats;
	}

	double FKineticSoftBodyCar::GetKineticEnergyKJ() const
	{
		return (0.5 * TotalMass * SpeedMs * SpeedMs) / 1000.0;
	}

	double FKineticSoftBodyCar::GetEquivalentDropMeters(double InSpeedKmh) const
	{
		const double Spd = (InSpeedKmh >= 0.0) ? InSpeedKmh : SpeedKmh;
		const double V = Spd / 3.6;
		return (V * V) / (2.0 * GRAVITY);
	}
}
