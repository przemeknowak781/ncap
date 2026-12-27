#include "KineticMechanicalVisuals.h"
#include "ProceduralMeshComponent.h"

using namespace KineticSim;

namespace KineticMech
{
	static FORCEINLINE double Sat(double X) { return X < 0.0 ? 0.0 : (X > 1.0 ? 1.0 : X); }

	static void AppendBoxSim(FDeformTemplatePart& Part, double Cx, double Cy, double Cz, double W, double H, double D, int32 SegX = 1, int32 SegY = 1, int32 SegZ = 1)
	{
		auto EmitFace = [&](const FVector3d& Origin, const FVector3d& UAxis, const FVector3d& VAxis, int32 Nu, int32 Nv, bool bFlip)
		{
			const int32 Base = Part.RestPosSim.Num();
			for (int32 J = 0; J <= Nv; ++J)
			{
				const double V = static_cast<double>(J) / Nv;
				for (int32 I = 0; I <= Nu; ++I)
				{
					const double U = static_cast<double>(I) / Nu;
					Part.RestPosSim.Add(Origin + UAxis * U + VAxis * V);
					Part.UVs.Add(FVector2D(U, V));
				}
			}
			const int32 Stride = Nu + 1;
			for (int32 J = 0; J < Nv; ++J)
			{
				for (int32 I = 0; I < Nu; ++I)
				{
					const int32 A = Base + J * Stride + I;
					const int32 B = A + 1;
					const int32 C = A + Stride;
					const int32 DIdx = C + 1;
					if (!bFlip)
					{
						Part.Indices.Add(A); Part.Indices.Add(C); Part.Indices.Add(B);
						Part.Indices.Add(B); Part.Indices.Add(C); Part.Indices.Add(DIdx);
					}
					else
					{
						Part.Indices.Add(A); Part.Indices.Add(B); Part.Indices.Add(C);
						Part.Indices.Add(B); Part.Indices.Add(DIdx); Part.Indices.Add(C);
					}
				}
			}
		};

		const FVector3d Mn(Cx - W * 0.5, Cy - H * 0.5, Cz - D * 0.5);
		// Verified outward UE CW winding on all 6 faces after SimToUE reflection
		EmitFace(FVector3d(Mn.X, Mn.Y + H, Mn.Z), FVector3d(W, 0, 0), FVector3d(0, 0, D), SegX, SegZ, false);   // +Y Top
		EmitFace(FVector3d(Mn.X, Mn.Y, Mn.Z + D), FVector3d(W, 0, 0), FVector3d(0, 0, -D), SegX, SegZ, false);  // -Y Bottom
		EmitFace(FVector3d(Mn.X, Mn.Y, Mn.Z + D), FVector3d(W, 0, 0), FVector3d(0, H, 0), SegX, SegY, true);    // +Z Front
		EmitFace(FVector3d(Mn.X + W, Mn.Y, Mn.Z), FVector3d(-W, 0, 0), FVector3d(0, H, 0), SegX, SegY, true);   // -Z Back
		EmitFace(FVector3d(Mn.X + W, Mn.Y, Mn.Z + D), FVector3d(0, 0, -D), FVector3d(0, H, 0), SegZ, SegY, true); // +X Left
		EmitFace(FVector3d(Mn.X, Mn.Y, Mn.Z), FVector3d(0, 0, D), FVector3d(0, H, 0), SegZ, SegY, true);        // -X Right
	}

	static void AppendTubeSim(FDeformTemplatePart& Part, int32 RadialSegs, int32 HeightSegs, double Radius, double Length, bool bAlongX)
	{
		const int32 Base = Part.RestPosSim.Num();
		for (int32 J = 0; J <= HeightSegs; ++J)
		{
			const double T = static_cast<double>(J) / HeightSegs;
			for (int32 I = 0; I <= RadialSegs; ++I)
			{
				const double Ang = (static_cast<double>(I) / RadialSegs) * UE_DOUBLE_TWO_PI;
				const double Ca = FMath::Cos(Ang) * Radius;
				const double Sa = FMath::Sin(Ang) * Radius;
				if (bAlongX)
				{
					Part.RestPosSim.Add(FVector3d((T - 0.5) * Length, Ca, Sa));
				}
				else
				{
					// Hose reference pose: (x, t in [0..1], z) matching CoolingPack.js!
					Part.RestPosSim.Add(FVector3d(Ca, T, Sa));
				}
				Part.UVs.Add(FVector2D(static_cast<float>(I) / RadialSegs, static_cast<float>(T)));
			}
		}
		const int32 Stride = RadialSegs + 1;
		for (int32 J = 0; J < HeightSegs; ++J)
		{
			for (int32 I = 0; I < RadialSegs; ++I)
			{
				const int32 A = Base + J * Stride + I;
				const int32 B = A + 1;
				const int32 C = A + Stride;
				const int32 D = C + 1;
				if (bAlongX)
				{
					Part.Indices.Add(A); Part.Indices.Add(B); Part.Indices.Add(C);
					Part.Indices.Add(B); Part.Indices.Add(D); Part.Indices.Add(C);
				}
				else
				{
					Part.Indices.Add(A); Part.Indices.Add(C); Part.Indices.Add(B);
					Part.Indices.Add(B); Part.Indices.Add(C); Part.Indices.Add(D);
				}
			}
		}
	}

	static void FinalizeTemplatePart(FDeformTemplatePart& Part, int32 SecIdx, const FLinearColor& Col, UProceduralMeshComponent* Comp, UMaterialInterface* Mat)
	{
		Part.SectionIdx = SecIdx;
		const int32 N = Part.RestPosSim.Num();
		Part.Colors.Init(Col, N);
		Part.OutPosUE.SetNumZeroed(N);
		Part.OutNormUE.Init(FVector::UpVector, N);
		TArray<FProcMeshTangent> EmptyTan;
		Comp->CreateMeshSection_LinearColor(SecIdx, Part.OutPosUE, Part.Indices, Part.OutNormUE, Part.UVs, Part.Colors, EmptyTan, false);
		if (Mat) Comp->SetMaterial(SecIdx, Mat);
	}

	static void RecomputeSmoothNormalsUE(const TArray<FVector>& PosUE, const TArray<int32>& Tris, TArray<FVector>& OutNormUE)
	{
		const int32 N = PosUE.Num();
		OutNormUE.SetNumZeroed(N);
		for (int32 T = 0; T + 2 < Tris.Num(); T += 3)
		{
			const int32 A = Tris[T], B = Tris[T + 1], C = Tris[T + 2];
			const FVector Fn = FVector::CrossProduct(PosUE[C] - PosUE[A], PosUE[B] - PosUE[A]);
			OutNormUE[A] += Fn;
			OutNormUE[B] += Fn;
			OutNormUE[C] += Fn;
		}
		for (int32 I = 0; I < N; ++I)
		{
			OutNormUE[I] = OutNormUE[I].GetSafeNormal();
		}
	}

	template<typename TFunc>
	static void WarpAndUploadPart(FDeformTemplatePart& Part, UProceduralMeshComponent* Comp, TFunc&& TransformFn)
	{
		const int32 N = Part.RestPosSim.Num();
		for (int32 I = 0; I < N; ++I)
		{
			const FVector3d& R = Part.RestPosSim[I];
			const FVector3d PSim = TransformFn(R.X, R.Y, R.Z);
			Part.OutPosUE[I] = SimToUE(PSim.X, PSim.Y, PSim.Z);
		}
		RecomputeSmoothNormalsUE(Part.OutPosUE, Part.Indices, Part.OutNormUE);
		TArray<FProcMeshTangent> EmptyTan;
		Comp->UpdateMeshSection_LinearColor(Part.SectionIdx, Part.OutPosUE, Part.OutNormUE, Part.UVs, Part.Colors, EmptyTan);
	}

	void FCoolingPackVisual::Build(
		UProceduralMeshComponent* Comp,
		UMaterialInterface* FinMat,
		UMaterialInterface* PolymerMat,
		UMaterialInterface* MetalMat,
		UMaterialInterface* RubberMat)
	{
		if (!Comp) return;
		Comp->ClearAllMeshSections();

		// 1. Radiator Core (exact CoolingPack.js dimensions)
		RadiatorCore = FDeformTemplatePart();
		AppendBoxSim(RadiatorCore, 0.0, 0.481, 1.79, 0.68, 0.27, 0.049, 16, 6, 1);
		FinalizeTemplatePart(RadiatorCore, 0, FLinearColor(0.58f, 0.61f, 0.66f), Comp, FinMat);

		// 2. Fan Shroud + Twin Fans + Tanks
		FanShroud = FDeformTemplatePart();
		AppendBoxSim(FanShroud, 0.0, 0.635, 1.79, 0.73, 0.041, 0.072, 12, 1, 1);
		AppendBoxSim(FanShroud, 0.0, 0.333, 1.79, 0.71, 0.029, 0.055, 10, 1, 1);
		for (double Sign : { -1.0, 1.0 })
		{
			AppendBoxSim(FanShroud, Sign * 0.35, 0.48, 1.79, 0.033, 0.30, 0.065, 1, 4, 1);
			// Twin electric fan hubs & blades
			const double Fx = Sign * 0.164;
			AppendBoxSim(FanShroud, Fx, 0.48, 1.75, 0.066, 0.066, 0.026, 1, 1, 1);
			for (int32 B = 0; B < 6; ++B)
			{
				const double Ang = (static_cast<double>(B) / 6.0) * UE_DOUBLE_TWO_PI;
				AppendBoxSim(FanShroud, Fx + 0.068 * FMath::Cos(Ang), 0.48 + 0.068 * FMath::Sin(Ang), 1.75, 0.062, 0.024, 0.008, 1, 1, 1);
			}
		}
		AppendBoxSim(FanShroud, 0.292, 0.681, 1.76, 0.062, 0.036, 0.062, 1, 1, 1); // expansion cap
		FinalizeTemplatePart(FanShroud, 1, FLinearColor(0.08f, 0.09f, 0.10f), Comp, PolymerMat);

		// 3. Slam Panel (Upper Core Support)
		SlamPanel = FDeformTemplatePart();
		AppendBoxSim(SlamPanel, 0.0, 0.661, 1.82, 1.05, 0.014, 0.068, 16, 1, 1);
		AppendBoxSim(SlamPanel, 0.0, 0.638, 1.853, 1.05, 0.046, 0.010, 16, 1, 1);
		FinalizeTemplatePart(SlamPanel, 2, FLinearColor(0.45f, 0.48f, 0.52f), Comp, MetalMat);

		// 4. Shock-Tower Strut Brace
		TowerBrace = FDeformTemplatePart();
		AppendTubeSim(TowerBrace, 8, 20, 0.016, 1.0336, true);
		for (double S : { -1.0, 1.0 })
		{
			AppendBoxSim(TowerBrace, S * 0.488, 0.0, 0.0, 0.07, 0.022, 0.049, 2, 1, 1);
		}
		FinalizeTemplatePart(TowerBrace, 3, FLinearColor(0.72f, 0.75f, 0.80f), Comp, MetalMat);

		// 5. Flexible Coolant Hose
		CoolantHose = FDeformTemplatePart();
		AppendTubeSim(CoolantHose, 8, 16, 0.022, 1.0, false);
		FinalizeTemplatePart(CoolantHose, 4, FLinearColor(0.06f, 0.065f, 0.07f), Comp, RubberMat);

		bBuilt = true;
	}

	void FCoolingPackVisual::Update(
		UProceduralMeshComponent* Comp,
		const FKineticSoftBodyCar& Car,
		const FVector3d& EnginePosSim,
		const FQuat& EngineQuatSim,
		FVector3d BraceL,
		FVector3d BraceR)
	{
		if (!bBuilt || !Comp) return;

		const FVector3d Left(Car.Basis.Left.X, Car.Basis.Left.Y, Car.Basis.Left.Z);
		const FVector3d Up(Car.Basis.Up.X, Car.Basis.Up.Y, Car.Basis.Up.Z);
		const FVector3d Fwd(Car.Basis.Forward.X, Car.Basis.Forward.Y, Car.Basis.Forward.Z);

		const TCHAR* Sides[3] = { TEXT("r"), TEXT("m"), TEXT("l") };
		for (int32 J = 0; J < 3; ++J)
		{
			const FSoftNode* A = Car.FindNode(FName(*FString::Printf(TEXT("f0_b%s"), Sides[J])));
			const FSoftNode* B = Car.FindNode(FName(*FString::Printf(TEXT("f1_b%s"), Sides[J])));
			if (!A || !B) continue;
			const double Span = (A->X - B->X) * Fwd.X + (A->Y - B->Y) * Fwd.Y + (A->Z - B->Z) * Fwd.Z;
			Pressure[J] = Sat((A->Lz - B->Lz - Span - 0.045) / 0.55);

			for (int32 Row = 0; Row < 2; ++Row)
			{
				const FName NodeId(*FString::Printf(TEXT("%s%s%s"),
					(J == 1 ? TEXT("f05_") : TEXT("f05_web_")),
					(Row ? TEXT("t") : TEXT("b")),
					Sides[J]));
				const FSoftNode* Nd = Car.FindNode(NodeId);
				if (!Nd) continue;
				Mounts[J + Row * 3] = FVector3d(Nd->X, Nd->Y, Nd->Z)
					+ Left * ((J - 1) * 0.38 - Nd->Lx)
					+ Up * ((Row ? 0.86 : 0.30) - Nd->Ly)
					+ Fwd * (1.79 - Nd->Lz);
			}
		}

		auto SurfaceFn = [this, &Up, &Fwd](double X, double Y, double Z) -> FVector3d
		{
			const int32 J = X < 0.0 ? 0 : 1;
			const double U = 1.0 + X / 0.38 - J;
			const double V = (Y - 0.30) / 0.56;
			const double Load = Pressure[J] + (Pressure[J + 1] - Pressure[J]) * Sat(U);
			const FVector3d P = FMath::Lerp(Mounts[J], Mounts[J + 1], U);
			const FVector3d Q = FMath::Lerp(Mounts[J + 3], Mounts[J + 4], U);
			FVector3d R = FMath::Lerp(P, Q, V);
			const double Buckle = 0.024 * FMath::Sin(29.0 * X + 6.0 * V) + 0.011 * FMath::Sin(59.0 * X - 3.0 * V);
			R += Up * (Load * (Buckle - 0.097 * V));
			R += Fwd * ((Z - 1.79) * (1.0 - 0.55 * Load) + Load * (0.55 * Buckle - 0.056 * V));
			return R;
		};

		WarpAndUploadPart(RadiatorCore, Comp, SurfaceFn);
		WarpAndUploadPart(FanShroud, Comp, SurfaceFn);
		WarpAndUploadPart(SlamPanel, Comp, SurfaceFn);

		// Flexible coolant hose from moving V8 block to upper radiator tank
		const FVector3d Start = EnginePosSim + FVector3d(EngineQuatSim.RotateVector(FVector(0.119, 0.125, 0.284)));
		const FVector3d End = SurfaceFn(0.275, 0.628, 1.755);
		const double Slack = Sat((0.32 - FVector3d::Distance(Start, End)) / 0.25);
		const FVector3d Axis = (End - Start).GetSafeNormal();
		FVector3d Normal = FVector3d::CrossProduct(Up, Axis);
		if (Normal.SizeSquared() < 1e-8) Normal = Left;
		Normal.Normalize();
		const FVector3d Binormal = FVector3d::CrossProduct(Axis, Normal).GetSafeNormal();

		WarpAndUploadPart(CoolantHose, Comp, [&](double X, double T, double Z) -> FVector3d
		{
			const double Arc = 4.0 * T * (1.0 - T);
			return FMath::Lerp(Start, End, T)
				+ Normal * (X + Arc * (0.025 + 0.055 * Slack))
				+ Binormal * (Z + Arc * (0.046 + 0.024 * Slack));
		});

		// Transverse shock-tower brace yielding toward firewall under hood contact
		if (!Car.Parts[static_cast<int32>(EPartId::Hood)].bDetached)
		{
			const FSoftNode* Mid = Car.FindNode(TEXT("hd_0_1"));
			const FSoftNode* LipL = Car.FindNode(TEXT("hd_0_2"));
			const FSoftNode* LipR = Car.FindNode(TEXT("hd_0_0"));
			auto ApplySetback = [&](FVector3d& EndPt, const FSoftNode* Lip)
			{
				if (!Lip || !Mid) return;
				const double CLip = (EndPt.X - Lip->X) * Fwd.X + (EndPt.Y - Lip->Y) * Fwd.Y + (EndPt.Z - Lip->Z) * Fwd.Z;
				const double CMid = (EndPt.X - Mid->X) * Fwd.X + (EndPt.Y - Mid->Y) * Fwd.Y + (EndPt.Z - Mid->Z) * Fwd.Z;
				const double Setback = FMath::Max(0.0, FMath::Max(CLip + 0.235, CMid + 0.235));
				EndPt -= Fwd * Setback;
			};
			ApplySetback(BraceL, LipL);
			ApplySetback(BraceR, LipR);
		}

		const double Loss = FMath::Max(0.0, 1.0336 - FVector3d::Distance(BraceL, BraceR));
		const double Bend = FMath::Min(0.165, FMath::Sqrt(0.36 * Loss) + 0.052 * Pressure[1]);
		WarpAndUploadPart(TowerBrace, Comp, [&](double X, double Y, double Z) -> FVector3d
		{
			const double T = X / 1.0336 + 0.5;
			const double Shape = 4.0 * T * (1.0 - T) * (1.0 + (Pressure[2] - Pressure[0]) * (T - 0.5));
			return FMath::Lerp(BraceR, BraceL, T) + Up * (Y - 0.24 * Shape * Bend) + Fwd * (Z - Shape * Bend);
		});
	}

	// --- WheelDetail: Profiled Tire Lathe (8 mm vs 1.6 mm), FlattenTire, DentRim, 6-Piston Caliper ---
	void BuildProfiledTire(FWheelVisualState& State, double Side, bool bWorn, UProceduralMeshComponent* WheelComp, UMaterialInterface* TireMat)
	{
		if (!WheelComp) return;
		State.bLastWorn = bWorn;
		State.bTireFlattened = false;

		// Exact 25-point BMW M3 tire cross-section profile from WheelDetail.js (negative R sentinel = groove floor)
		const double Floor = 0.344 - (bWorn ? 0.0016 : 0.008);
		const double Profile[25][3] = {
			{ -0.168, 0.252,   0 }, { -0.176, 0.298,  54 }, { -0.174, 0.326,  90 },
			{ -0.164, 0.338, 106 }, { -0.150, 0.343, 126 },
			{ -0.105, 0.344, 186 }, { -0.102,  -1.0, 190 }, { -0.096,  -1.0, 198 }, { -0.093, 0.344, 202 },
			{ -0.046, 0.344, 264 }, { -0.043,  -1.0, 268 }, { -0.037,  -1.0, 276 }, { -0.034, 0.344, 280 },
			{  0.013, 0.344, 342 }, {  0.016,  -1.0, 346 }, {  0.022,  -1.0, 354 }, {  0.025, 0.344, 358 },
			{  0.070, 0.343, 418 }, {  0.083, 0.339, 431 }, {  0.093, 0.329, 442 },
			{  0.099, 0.315, 456 }, {  0.101, 0.295, 477 }, {  0.100, 0.278, 493 },
			{  0.096, 0.265, 504 }, {  0.093, 0.252, 512 },
		};

		constexpr int32 ProfCount = 25;
		constexpr int32 RadialSegs = 48;

		State.TireRestPosSim.Reset((RadialSegs + 1) * ProfCount);
		State.TireRestNormSim.Reset((RadialSegs + 1) * ProfCount);
		State.TireUVs.Reset((RadialSegs + 1) * ProfCount);
		State.TireColors.Reset((RadialSegs + 1) * ProfCount);
		State.TireIndicesUE.Reset(RadialSegs * (ProfCount - 1) * 6);

		// Lathe around wheel spin axis (+X in sim local, rotated by Side)
		for (int32 S = 0; S <= RadialSegs; ++S)
		{
			const double U = static_cast<double>(S) / RadialSegs;
			const double Ang = U * UE_DOUBLE_TWO_PI;
			const double Cy = FMath::Cos(Ang);
			const double Cz = FMath::Sin(Ang);

			for (int32 P = 0; P < ProfCount; ++P)
			{
				const double Ax = Side * Profile[P][0];
				const double R = (Profile[P][1] < 0.0) ? Floor : Profile[P][1];
				State.TireRestPosSim.Add(FVector3d(Ax, R * Cy, R * Cz));
				State.TireRestNormSim.Add(FVector3d(0.0, Cy, Cz));
				State.TireUVs.Add(FVector2D(1.0 - U, Profile[P][2] / 512.0));
				// Darken tread grooves slightly so 8mm vs 1.6mm channels are visibly distinct!
				const bool bInGroove = Profile[P][1] < 0.0;
				const float Shade = bInGroove ? (bWorn ? 0.06f : 0.02f) : 0.075f;
				State.TireColors.Add(FLinearColor(Shade, Shade, Shade + 0.005f, 1.0f));
			}
		}

		for (int32 S = 0; S < RadialSegs; ++S)
		{
			for (int32 P = 0; P < ProfCount - 1; ++P)
			{
				const int32 A = S * ProfCount + P;
				const int32 B = (S + 1) * ProfCount + P;
				const int32 C = A + 1;
				const int32 D = B + 1;
				if (Side > 0.0)
				{
					State.TireIndicesUE.Add(A); State.TireIndicesUE.Add(B); State.TireIndicesUE.Add(C);
					State.TireIndicesUE.Add(B); State.TireIndicesUE.Add(D); State.TireIndicesUE.Add(C);
				}
				else
				{
					State.TireIndicesUE.Add(A); State.TireIndicesUE.Add(C); State.TireIndicesUE.Add(B);
					State.TireIndicesUE.Add(B); State.TireIndicesUE.Add(C); State.TireIndicesUE.Add(D);
				}
			}
		}

		const int32 N = State.TireRestPosSim.Num();
		State.TireOutPosUE.SetNumUninitialized(N);
		State.TireOutNormUE.SetNumUninitialized(N);
		for (int32 I = 0; I < N; ++I)
		{
			State.TireOutPosUE[I] = SimToUE(State.TireRestPosSim[I].X, State.TireRestPosSim[I].Y, State.TireRestPosSim[I].Z);
		}
		RecomputeSmoothNormalsUE(State.TireOutPosUE, State.TireIndicesUE, State.TireOutNormUE);

		TArray<FProcMeshTangent> EmptyTan;
		WheelComp->CreateMeshSection_LinearColor(0, State.TireOutPosUE, State.TireIndicesUE, State.TireOutNormUE, State.TireUVs, State.TireColors, EmptyTan, false);
		if (TireMat) WheelComp->SetMaterial(0, TireMat);
	}

	void UpdateFlattenedTire(FWheelVisualState& State, const FSoftWheel& W, double LoadSquash, UProceduralMeshComponent* WheelComp)
	{
		if (!WheelComp || State.TireRestPosSim.Num() == 0) return;

		const bool bNeedsDeform = (W.Pressure < 0.999 && W.bGrounded) || (LoadSquash > 0.002);
		if (!bNeedsDeform)
		{
			if (State.bTireFlattened)
			{
				State.bTireFlattened = false;
				const int32 N = State.TireRestPosSim.Num();
				for (int32 I = 0; I < N; ++I)
				{
					State.TireOutPosUE[I] = SimToUE(State.TireRestPosSim[I].X, State.TireRestPosSim[I].Y, State.TireRestPosSim[I].Z);
				}
				RecomputeSmoothNormalsUE(State.TireOutPosUE, State.TireIndicesUE, State.TireOutNormUE);
				TArray<FProcMeshTangent> EmptyTan;
				WheelComp->UpdateMeshSection_LinearColor(0, State.TireOutPosUE, State.TireOutNormUE, State.TireUVs, State.TireColors, EmptyTan);
			}
			return;
		}

		State.bTireFlattened = true;
		const double C = FMath::Cos(W.SpinAngle);
		const double S = FMath::Sin(W.SpinAngle);
		const int32 N = State.TireRestPosSim.Num();
		for (int32 I = 0; I < N; ++I)
		{
			const FVector3d& R = State.TireRestPosSim[I];
			// Down = vertical projection along -Up in non-spinning wheel frame (stays pinned on road while wheel spins!)
			const double Down = R.Z * S - R.Y * C;
			const double FlatSquash = (W.Pressure < 0.999 && W.bGrounded) ? FMath::Max(0.0, Down - W.Radius - 0.004) : 0.0;
			// Non-spinning vertical load squash (exact match to squash.scale.y = 1 - load without squashing rim!)
			const double VerticalSquash = Down * LoadSquash;
			const double TotalLift = FlatSquash + VerticalSquash;
			const double Wall = Sat((Down - 0.22) / 0.075);
			const double SignX = (R.X + 0.04 * W.Side) >= 0.0 ? 1.0 : -1.0;
			const double Bulge = (1.0 - W.Pressure) * Wall * SignX * 0.023;
			State.TireOutPosUE[I] = SimToUE(R.X + Bulge, R.Y + C * TotalLift, R.Z - S * TotalLift);
		}
		RecomputeSmoothNormalsUE(State.TireOutPosUE, State.TireIndicesUE, State.TireOutNormUE);
		TArray<FProcMeshTangent> EmptyTan;
		WheelComp->UpdateMeshSection_LinearColor(0, State.TireOutPosUE, State.TireOutNormUE, State.TireUVs, State.TireColors, EmptyTan);
	}

	void UpdateDentedRim(FWheelVisualState& State, const FSoftWheel& W, UProceduralMeshComponent* WheelComp)
	{
		if (!WheelComp || !State.bHasImportedRim || State.RimRestPosSim.Num() == 0) return;
		if (State.LastDent == W.RimDent && State.LastDentAngle == W.DentAngle) return;

		State.LastDent = W.RimDent;
		State.LastDentAngle = W.DentAngle;
		const int32 N = State.RimRestPosSim.Num();

		if (W.RimDent <= 1e-6)
		{
			for (int32 I = 0; I < N; ++I)
			{
				State.RimOutPosUE[I] = SimToUE(State.RimRestPosSim[I].X, State.RimRestPosSim[I].Y, State.RimRestPosSim[I].Z);
				State.RimOutNormUE[I] = SimDirToUE(State.RimRestNormSim[I].X, State.RimRestNormSim[I].Y, State.RimRestNormSim[I].Z).GetSafeNormal();
			}
		}
		else
		{
			const double Cy = FMath::Cos(W.DentAngle);
			const double Cz = FMath::Sin(W.DentAngle);
			for (int32 I = 0; I < N; ++I)
			{
				const FVector3d& P = State.RimRestPosSim[I];
				const FVector3d& Nm = State.RimRestNormSim[I];
				const double Depth = FMath::Max(0.0, (P.Y * Cy + P.Z * Cz - 0.185) / 0.084);
				const double Dent = W.RimDent * FMath::Min(1.0, Depth * Depth);
				const double K = (Depth >= 1.0) ? 0.0 : (W.RimDent * 2.0 * Depth / 0.084);
				const double Corr = K * (0.017 * W.Side * Nm.X + 0.039 * (Nm.Y * Cy + Nm.Z * Cz)) / FMath::Max(0.05, 1.0 - 0.039 * K);
				const FVector3d AdjN = FVector3d(Nm.X, Nm.Y + Corr * Cy, Nm.Z + Corr * Cz).GetSafeNormal();
				const FVector3d AdjP(P.X - W.Side * Dent * 0.017, P.Y - Dent * Cy * 0.039, P.Z - Dent * Cz * 0.039);
				State.RimOutPosUE[I] = SimToUE(AdjP.X, AdjP.Y, AdjP.Z);
				State.RimOutNormUE[I] = SimDirToUE(AdjN.X, AdjN.Y, AdjN.Z).GetSafeNormal();
			}
		}
		TArray<FProcMeshTangent> EmptyTan;
		WheelComp->UpdateMeshSection_LinearColor(1, State.RimOutPosUE, State.RimOutNormUE, State.RimUVs, State.RimColors, EmptyTan);
	}

	void BuildCaliperMesh(UProceduralMeshComponent* CaliperComp, double Side, bool bIsFront, UMaterialInterface* CaliperMat)
	{
		if (!CaliperComp) return;
		CaliperComp->ClearAllMeshSections();
		FDeformTemplatePart Cal;
		// Exact WheelDetail.js / CarVisuals.js 6-piston M brake caliper pose:
		// Front wheels sit aft of hub (-0.153m), rear wheels sit forward (+0.153m), y = +0.036m, tilted ±0.23 rad!
		const double Sx = Side * 0.046;
		const double ZPos = bIsFront ? -0.153 : 0.153;
		const double Tilt = bIsFront ? 0.23 : -0.23;
		AppendBoxSim(Cal, Sx, 0.0, 0.0, 0.072, 0.188, 0.058, 1, 1, 1);
		AppendBoxSim(Cal, Sx + Side * 0.024, 0.0, 0.0, 0.022, 0.160, 0.044, 1, 1, 1);

		const double Ct = FMath::Cos(Tilt), St = FMath::Sin(Tilt);
		const int32 N = Cal.RestPosSim.Num();
		Cal.OutPosUE.SetNumUninitialized(N);
		Cal.Colors.Init(FLinearColor(0.85f, 0.06f, 0.04f, 1.f), N);
		for (int32 I = 0; I < N; ++I)
		{
			const FVector3d& P = Cal.RestPosSim[I];
			const double Ry = P.Y * Ct - P.Z * St + 0.036;
			const double Rz = P.Y * St + P.Z * Ct + ZPos;
			Cal.OutPosUE[I] = SimToUE(P.X, Ry, Rz);
		}
		RecomputeSmoothNormalsUE(Cal.OutPosUE, Cal.Indices, Cal.OutNormUE);

		TArray<FProcMeshTangent> EmptyTan;
		CaliperComp->CreateMeshSection_LinearColor(0, Cal.OutPosUE, Cal.Indices, Cal.OutNormUE, Cal.UVs, Cal.Colors, EmptyTan, false);
		if (CaliperMat) CaliperComp->SetMaterial(0, CaliperMat);
	}

	void BindHeadlampCovers(FHeadlampState Lamps[2], const TArray<FVector3d>& CoverRestPosSim)
	{
		if (CoverRestPosSim.Num() == 0) return;
		const double Targets[3][3] = {
			{ 0.46, 0.62, 2.01 },
			{ 0.71, 0.63, 1.85 },
			{ 0.57, 0.71, 1.94 }
		};
		for (int32 Li = 0; Li < 2; ++Li)
		{
			Lamps[Li].Side = (Li == 0) ? 1.0 : -1.0;
			for (int32 A = 0; A < 3; ++A)
			{
				const FVector3d Target(Lamps[Li].Side * Targets[A][0], Targets[A][1], Targets[A][2]);
				int32 Best = 0;
				double BestD2 = 1e18;
				for (int32 I = 0; I < CoverRestPosSim.Num(); ++I)
				{
					const double D2 = FVector3d::DistSquared(CoverRestPosSim[I], Target);
					if (D2 < BestD2) { BestD2 = D2; Best = I; }
				}
				Lamps[Li].Anchors[A].VertIndex = Best;
				Lamps[Li].Anchors[A].RestSim = CoverRestPosSim[Best];
			}
			Lamps[Li].bBound = true;
		}
	}

	void EvaluateHeadlampCovers(
		FHeadlampState Lamps[2],
		const TArray<FVector3d>& CoverLivePosSim,
		const FCarBasis& Basis,
		const FVector3d& RefOrigin)
	{
		const FVector3d Orig(Basis.FloorPos.X, Basis.FloorPos.Y, Basis.FloorPos.Z);
		const FVector3d L(Basis.Left.X, Basis.Left.Y, Basis.Left.Z);
		const FVector3d U(Basis.Up.X, Basis.Up.Y, Basis.Up.Z);
		const FVector3d F(Basis.Forward.X, Basis.Forward.Y, Basis.Forward.Z);

		for (int32 Li = 0; Li < 2; ++Li)
		{
			FHeadlampState& Lamp = Lamps[Li];
			if (!Lamp.bBound) { Lamp.bIntactCover = true; continue; }

			FVector3d Offsets[3];
			FVector3d Mean = FVector3d::ZeroVector;
			for (int32 A = 0; A < 3; ++A)
			{
				const int32 Vi = Lamp.Anchors[A].VertIndex;
				if (!CoverLivePosSim.IsValidIndex(Vi)) { Lamp.bIntactCover = true; continue; }
				const FVector3d Rel = Lamp.Anchors[A].RestSim - RefOrigin;
				const FVector3d Rigid = Orig + L * Rel.X + U * Rel.Y + F * Rel.Z;
				const FVector3d WorldDelta = CoverLivePosSim[Vi] - Rigid;
				// Express in car local basis
				Offsets[A] = FVector3d(
					FVector3d::DotProduct(WorldDelta, L),
					FVector3d::DotProduct(WorldDelta, U),
					FVector3d::DotProduct(WorldDelta, F));
				Mean += Offsets[A];
			}
			Mean /= 3.0;
			Lamp.LiveOffsetSim = Mean;

			bool bFits = true;
			for (int32 A = 0; A < 3; ++A)
			{
				if (FVector3d::DistSquared(Offsets[A], Mean) >= 0.035 * 0.035)
				{
					bFits = false;
					break;
				}
			}
			Lamp.bIntactCover = bFits;
		}
	}
}
