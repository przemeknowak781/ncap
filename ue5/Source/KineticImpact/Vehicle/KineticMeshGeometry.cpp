#include "KineticMeshGeometry.h"

namespace KineticGeo
{
	void FTriBucket::Append(const FTriBucket& Other)
	{
		Pos.Append(Other.Pos);
		Norm.Append(Other.Norm);
		UV.Append(Other.UV);
	}

	void SubdivideLongTriangles(FTriBucket& Bucket, double MaxEdgeLen, int32 MaxPasses)
	{
		const double Limit = MaxEdgeLen * MaxEdgeLen;
		const bool bHasNorm = Bucket.Norm.Num() == Bucket.Pos.Num();
		const bool bHasUV = Bucket.UV.Num() == Bucket.Pos.Num();

		FVector3d P[6];
		FVector3d N[6];
		FVector2d U[6];

		auto LenSq = [&P](int32 A, int32 B) -> double
		{
			return FVector3d::DistSquared(P[A], P[B]);
		};

		for (int32 Pass = 0; Pass < MaxPasses; ++Pass)
		{
			FTriBucket Out;
			const int32 NumTris = Bucket.NumTris();
			Out.Pos.Reserve(Bucket.Pos.Num() * 2);
			if (bHasNorm) Out.Norm.Reserve(Bucket.Norm.Num() * 2);
			if (bHasUV) Out.UV.Reserve(Bucket.UV.Num() * 2);

			auto EmitVert = [&](int32 V)
			{
				Out.Pos.Add(P[V]);
				if (bHasNorm) Out.Norm.Add(N[V]);
				if (bHasUV) Out.UV.Add(U[V]);
			};
			auto EmitTri = [&](int32 A, int32 B, int32 C)
			{
				EmitVert(A); EmitVert(B); EmitVert(C);
			};

			for (int32 T = 0; T < NumTris; ++T)
			{
				const int32 Base = T * 3;
				for (int32 K = 0; K < 3; ++K)
				{
					P[K] = Bucket.Pos[Base + K];
					if (bHasNorm) N[K] = Bucket.Norm[Base + K];
					if (bHasUV) U[K] = Bucket.UV[Base + K];
				}

				int32 Count = 0, Split = 0, Unsplit = 0;
				for (int32 A = 0; A < 3; ++A)
				{
					const int32 B = (A + 1) % 3;
					if (LenSq(A, B) <= Limit)
					{
						Unsplit = A;
						continue;
					}
					++Count;
					Split = A;
					const int32 M = 3 + A;
					P[M] = (P[A] + P[B]) * 0.5;
					if (bHasNorm)
					{
						FVector3d Nm = N[A] + N[B];
						const double L = Nm.Size();
						N[M] = L > 1e-12 ? (Nm / L) : FVector3d(0.0, 1.0, 0.0);
					}
					if (bHasUV)
					{
						U[M] = (U[A] + U[B]) * 0.5;
					}
				}

				if (Count == 0)
				{
					EmitTri(0, 1, 2);
				}
				else if (Count == 3)
				{
					EmitTri(0, 3, 5);
					EmitTri(1, 4, 3);
					EmitTri(2, 5, 4);
					EmitTri(3, 4, 5);
				}
				else if (Count == 1)
				{
					const int32 A = Split;
					const int32 B = (A + 1) % 3;
					const int32 C = (A + 2) % 3;
					EmitTri(A, 3 + A, C);
					EmitTri(3 + A, B, C);
				}
				else
				{
					// Two edges split: use shorter diagonal in quad
					const int32 C = Unsplit;
					const int32 A = (C + 1) % 3;
					const int32 B = (C + 2) % 3;
					const int32 AB = 3 + A;
					const int32 BC = 3 + B;
					EmitTri(AB, B, BC);
					if (LenSq(A, BC) < LenSq(AB, C))
					{
						EmitTri(A, AB, BC);
						EmitTri(A, BC, C);
					}
					else
					{
						EmitTri(A, AB, C);
						EmitTri(AB, BC, C);
					}
				}
			}

			if (Out.Pos.Num() == Bucket.Pos.Num()) break;
			Bucket = MoveTemp(Out);
		}
	}

	void SplitTrianglesByPlane(
		const FTriBucket& Src,
		double Nx, double Ny, double Nz, double Offset,
		FTriBucket& OutPosSide,
		FTriBucket& OutNegSide)
	{
		OutPosSide.Reset();
		OutNegSide.Reset();
		const bool bHasNorm = Src.Norm.Num() == Src.Pos.Num();
		const bool bHasUV = Src.UV.Num() == Src.Pos.Num();
		const int32 NumTris = Src.NumTris();

		struct FClipVert
		{
			FVector3d P;
			FVector3d N;
			FVector2d UV;
			double D;
		};

		auto PushTri = [&](FTriBucket& Dst, const FClipVert& A, const FClipVert& B, const FClipVert& C)
		{
			Dst.Pos.Add(A.P); Dst.Pos.Add(B.P); Dst.Pos.Add(C.P);
			if (bHasNorm) { Dst.Norm.Add(A.N); Dst.Norm.Add(B.N); Dst.Norm.Add(C.N); }
			if (bHasUV) { Dst.UV.Add(A.UV); Dst.UV.Add(B.UV); Dst.UV.Add(C.UV); }
		};

		auto Interp = [](const FClipVert& V1, const FClipVert& V2, double T) -> FClipVert
		{
			FClipVert R;
			R.P = V1.P + (V2.P - V1.P) * T;
			FVector3d Nm = V1.N + (V2.N - V1.N) * T;
			const double L = Nm.Size();
			R.N = L > 1e-12 ? (Nm / L) : FVector3d(0.0, 1.0, 0.0);
			R.UV = V1.UV + (V2.UV - V1.UV) * T;
			R.D = 0.0;
			return R;
		};

		for (int32 T = 0; T < NumTris; ++T)
		{
			const int32 Base = T * 3;
			FClipVert V[3];
			for (int32 K = 0; K < 3; ++K)
			{
				V[K].P = Src.Pos[Base + K];
				V[K].N = bHasNorm ? Src.Norm[Base + K] : FVector3d(0.0, 1.0, 0.0);
				V[K].UV = bHasUV ? Src.UV[Base + K] : FVector2d::ZeroVector;
				V[K].D = V[K].P.X * Nx + V[K].P.Y * Ny + V[K].P.Z * Nz - Offset;
			}

			const bool D0 = V[0].D >= 0.0;
			const bool D1 = V[1].D >= 0.0;
			const bool D2 = V[2].D >= 0.0;
			if (D0 && D1 && D2) { PushTri(OutPosSide, V[0], V[1], V[2]); continue; }
			if (!D0 && !D1 && !D2) { PushTri(OutNegSide, V[0], V[1], V[2]); continue; }

			FClipVert VA = V[0], VB = V[1], VC = V[2];
			bool bLonePos = D0;
			if (D0 == D1) { VA = V[2]; VB = V[0]; VC = V[1]; bLonePos = D2; }
			else if (D0 == D2) { VA = V[1]; VB = V[2]; VC = V[0]; bLonePos = D1; }

			const double TAB = VA.D / (VA.D - VB.D);
			const double TAC = VA.D / (VA.D - VC.D);
			const FClipVert MAB = Interp(VA, VB, TAB);
			const FClipVert MAC = Interp(VA, VC, TAC);

			FTriBucket& LoneDst = bLonePos ? OutPosSide : OutNegSide;
			FTriBucket& PairDst = bLonePos ? OutNegSide : OutPosSide;
			PushTri(LoneDst, VA, MAB, MAC);
			PushTri(PairDst, MAB, VB, VC);
			PushTri(PairDst, MAB, VC, MAC);
		}
	}

	void ExtractCleanBoxRegion(
		const FTriBucket& Src,
		double XMin, double XMax,
		double YMin, double YMax,
		double ZMin, double ZMax,
		FTriBucket& OutInside,
		FTriBucket& OutOutside)
	{
		OutInside.Reset();
		OutOutside.Reset();

		FTriBucket Cur = Src;
		const double Cuts[6][4] = {
			{  1.0,  0.0,  0.0,  XMin },
			{ -1.0,  0.0,  0.0, -XMax },
			{  0.0,  1.0,  0.0,  YMin },
			{  0.0, -1.0,  0.0, -YMax },
			{  0.0,  0.0,  1.0,  ZMin },
			{  0.0,  0.0, -1.0, -ZMax },
		};

		for (int32 Ci = 0; Ci < 6; ++Ci)
		{
			if (Cur.IsEmpty()) break;
			FTriBucket PosSide, NegSide;
			SplitTrianglesByPlane(Cur, Cuts[Ci][0], Cuts[Ci][1], Cuts[Ci][2], Cuts[Ci][3], PosSide, NegSide);
			OutOutside.Append(NegSide);
			Cur = MoveTemp(PosSide);
		}
		OutInside = MoveTemp(Cur);
	}

	struct FVertWeldKey
	{
		int64 Px, Py, Pz;
		int32 Nx, Ny, Nz;
		int32 U, V;

		bool operator==(const FVertWeldKey& O) const
		{
			return Px == O.Px && Py == O.Py && Pz == O.Pz
				&& Nx == O.Nx && Ny == O.Ny && Nz == O.Nz
				&& U == O.U && V == O.V;
		}
	};

	FORCEINLINE uint32 GetTypeHash(const FVertWeldKey& K)
	{
		uint32 H = HashCombine(::GetTypeHash(K.Px), ::GetTypeHash(K.Py));
		H = HashCombine(H, ::GetTypeHash(K.Pz));
		H = HashCombine(H, ::GetTypeHash(K.Nx));
		H = HashCombine(H, ::GetTypeHash(K.Ny));
		H = HashCombine(H, ::GetTypeHash(K.Nz));
		H = HashCombine(H, ::GetTypeHash(K.U));
		H = HashCombine(H, ::GetTypeHash(K.V));
		return H;
	}

	FWeldedMesh WeldVertices(const FTriBucket& Bucket, double Tolerance)
	{
		FWeldedMesh Out;
		const int32 N = Bucket.Pos.Num();
		if (N == 0) return Out;

		const bool bHasNorm = Bucket.Norm.Num() == N;
		const bool bHasUV = Bucket.UV.Num() == N;
		const double InvTol = 1.0 / FMath::Max(1e-9, Tolerance);

		TMap<FVertWeldKey, int32> Map;
		Map.Reserve(N);
		Out.Indices.SetNumUninitialized(N);

		for (int32 I = 0; I < N; ++I)
		{
			const FVector3d& P = Bucket.Pos[I];
			const FVector3d Nm = bHasNorm ? Bucket.Norm[I] : FVector3d(0.0, 1.0, 0.0);
			const FVector2d UV = bHasUV ? Bucket.UV[I] : FVector2d::ZeroVector;

			FVertWeldKey Key;
			Key.Px = FMath::RoundToInt64(P.X * InvTol);
			Key.Py = FMath::RoundToInt64(P.Y * InvTol);
			Key.Pz = FMath::RoundToInt64(P.Z * InvTol);
			Key.Nx = FMath::RoundToInt(Nm.X * 1000.0);
			Key.Ny = FMath::RoundToInt(Nm.Y * 1000.0);
			Key.Nz = FMath::RoundToInt(Nm.Z * 1000.0);
			Key.U  = FMath::RoundToInt(UV.X * 10000.0);
			Key.V  = FMath::RoundToInt(UV.Y * 10000.0);

			if (const int32* Found = Map.Find(Key))
			{
				Out.Indices[I] = *Found;
			}
			else
			{
				const int32 NewIdx = Out.Pos.Add(P);
				Out.Norm.Add(Nm);
				Out.UV.Add(UV);
				Map.Add(Key, NewIdx);
				Out.Indices[I] = NewIdx;
			}
		}
		return Out;
	}

	struct FPosOnlyKey
	{
		int64 X, Y, Z;
		bool operator==(const FPosOnlyKey& O) const { return X == O.X && Y == O.Y && Z == O.Z; }
	};
	FORCEINLINE uint32 GetTypeHash(const FPosOnlyKey& K)
	{
		return HashCombine(HashCombine(::GetTypeHash(K.X), ::GetTypeHash(K.Y)), ::GetTypeHash(K.Z));
	}

	void ClassifyPanels(
		const TArray<FVector3d>& LocalPositions,
		const TArray<uint32>& Indices,
		const FString& LowerMatName,
		TArray<EClassifiedPanel>& OutFacePanels)
	{
		const int32 Count = Indices.Num() > 0 ? Indices.Num() : LocalPositions.Num();
		const int32 NumTris = Count / 3;
		OutFacePanels.Init(EClassifiedPanel::None, NumTris);

		// Fixed material-to-panel mappings (exact match to BodyPanels.js, tolerant of UE material prefixes/suffixes)
		if (LowerMatName.Contains(TEXT("badges0011"))) { OutFacePanels.Init(EClassifiedPanel::Hood, NumTris); return; }
		if (LowerMatName.Contains(TEXT("misc1")) || LowerMatName.Contains(TEXT("cab1"))) { OutFacePanels.Init(EClassifiedPanel::DoorFL, NumTris); return; }
		if (LowerMatName.Contains(TEXT("misc0011")) || LowerMatName.Contains(TEXT("cab0021"))) { OutFacePanels.Init(EClassifiedPanel::DoorFR, NumTris); return; }

		const bool bIsExt = LowerMatName.Contains(TEXT("extl21"));
		const bool bIsCab001 = LowerMatName.Contains(TEXT("cab0011"));
		if (!bIsExt && !bIsCab001) return;

		TArray<int32> Parents;
		Parents.SetNumUninitialized(NumTris);
		for (int32 T = 0; T < NumTris; ++T) Parents[T] = T;

		auto FindRoot = [&Parents](int32 I) -> int32
		{
			while (Parents[I] != I)
			{
				Parents[I] = Parents[Parents[I]];
				I = Parents[I];
			}
			return I;
		};

		TMap<FPosOnlyKey, int32> FirstFace;
		FirstFace.Reserve(NumTris * 2);

		for (int32 T = 0; T < NumTris; ++T)
		{
			for (int32 K = 3 * T; K < 3 * T + 3; ++K)
			{
				const int32 Vi = Indices.Num() > 0 ? static_cast<int32>(Indices[K]) : K;
				const FVector3d& P = LocalPositions[Vi];
				FPosOnlyKey Key;
				Key.X = FMath::RoundToInt64(P.X * 1e5);
				Key.Y = FMath::RoundToInt64(P.Y * 1e5);
				Key.Z = FMath::RoundToInt64(P.Z * 1e5);
				if (const int32* First = FirstFace.Find(Key))
				{
					Parents[FindRoot(T)] = FindRoot(*First);
				}
				else
				{
					FirstFace.Add(Key, T);
				}
			}
		}

		struct FCompBounds
		{
			double X0 = 1e9, X1 = -1e9, Y0 = 1e9, Y1 = -1e9, Z0 = 1e9, Z1 = -1e9;
			EClassifiedPanel Panel = EClassifiedPanel::None;
		};
		TMap<int32, FCompBounds> BoundsMap;

		for (int32 K = 0; K < Count; ++K)
		{
			const int32 RootId = FindRoot(K / 3);
			FCompBounds& B = BoundsMap.FindOrAdd(RootId);
			const int32 Vi = Indices.Num() > 0 ? static_cast<int32>(Indices[K]) : K;
			const FVector3d& P = LocalPositions[Vi];
			B.X0 = FMath::Min(B.X0, P.X); B.X1 = FMath::Max(B.X1, P.X);
			B.Y0 = FMath::Min(B.Y0, P.Y); B.Y1 = FMath::Max(B.Y1, P.Y);
			B.Z0 = FMath::Min(B.Z0, P.Z); B.Z1 = FMath::Max(B.Z1, P.Z);
		}

		for (auto& Pair : BoundsMap)
		{
			FCompBounds& B = Pair.Value;
			const double MidX = 0.5 * (B.X0 + B.X1);
			if (B.Z0 > 0.45 && B.Z1 > 1.75 && B.Y0 > 0.58 && B.Y1 < 1.14 && FMath::Abs(MidX) < 0.25 && (B.X1 - B.X0) > 0.60)
			{
				B.Panel = EClassifiedPanel::Hood;
			}
			else if (bIsCab001 && B.Z0 > -0.65 && B.Z1 < 0.25 && B.Y0 > 0.28 && B.Y1 < 1.15 && (B.X0 > 0.08 || B.X1 < -0.08))
			{
				B.Panel = EClassifiedPanel::Seat;
			}
			else if (bIsExt && B.Z0 > -0.75 && B.Z1 < 0.85 && B.Y0 > 0.25 && B.Y1 < 1.15 && (B.X0 > 0.62 || B.X1 < -0.62))
			{
				B.Panel = B.X0 > 0.0 ? EClassifiedPanel::DoorFL : EClassifiedPanel::DoorFR;
			}
		}

		bool bFoundHood = false;
		for (int32 T = 0; T < NumTris; ++T)
		{
			OutFacePanels[T] = BoundsMap[FindRoot(T)].Panel;
			if (OutFacePanels[T] == EClassifiedPanel::Hood) bFoundHood = true;
		}

		// Fallback if UE Interchange merged hood seams with adjacent cowl/fender vertices
		if (bIsExt && !bFoundHood)
		{
			for (int32 T = 0; T < NumTris; ++T)
			{
				if (OutFacePanels[T] != EClassifiedPanel::None) continue;
				const int32 I0 = Indices.Num() > 0 ? static_cast<int32>(Indices[T * 3 + 0]) : (T * 3 + 0);
				const int32 I1 = Indices.Num() > 0 ? static_cast<int32>(Indices[T * 3 + 1]) : (T * 3 + 1);
				const int32 I2 = Indices.Num() > 0 ? static_cast<int32>(Indices[T * 3 + 2]) : (T * 3 + 2);
				const FVector3d C = (LocalPositions[I0] + LocalPositions[I1] + LocalPositions[I2]) / 3.0;
				if (C.Z > 0.74 && C.Z < 2.12 && C.Y > 0.72 && C.Y < 1.04 && FMath::Abs(C.X) < 0.73)
				{
					OutFacePanels[T] = EClassifiedPanel::Hood;
				}
			}
		}
	}
}
