#pragma once

#include "CoreMinimal.h"
#include "Physics/KineticPhysicsTypes.h"

namespace KineticGeo
{
	/** Flat triangle bucket in simulator local coordinates (meters: +X left, +Y up, +Z forward). */
	struct FTriBucket
	{
		TArray<FVector3d> Pos;  // 3 * NumTris
		TArray<FVector3d> Norm; // 3 * NumTris (or empty)
		TArray<FVector2d> UV;   // 3 * NumTris (or empty)

		FORCEINLINE int32 NumTris() const { return Pos.Num() / 3; }
		FORCEINLINE bool IsEmpty() const { return Pos.Num() == 0; }
		void Reset() { Pos.Reset(); Norm.Reset(); UV.Reset(); }
		void Append(const FTriBucket& Other);
	};

	/** Indexed welded mesh in simulator local coordinates. */
	struct FWeldedMesh
	{
		TArray<FVector3d> Pos;
		TArray<FVector3d> Norm;
		TArray<FVector2d> UV;
		TArray<int32> Indices;
	};

	/**
	 * Consistent edge-length triangle subdivision (port of src/vehicle/subdivide.js).
	 * Splits every edge longer than MaxEdgeLen independently so adjacent faces share
	 * identical midpoints across UV seams and panel borders.
	 */
	void SubdivideLongTriangles(FTriBucket& Bucket, double MaxEdgeLen = 0.14, int32 MaxPasses = 3);

	/**
	 * Clip flat triangles against plane (Nx*x + Ny*y + Nz*z - Offset = 0).
	 * Exact port of splitTrianglesByPlane in CarVisuals.js.
	 */
	void SplitTrianglesByPlane(
		const FTriBucket& Src,
		double Nx, double Ny, double Nz, double Offset,
		FTriBucket& OutPosSide,
		FTriBucket& OutNegSide);

	/**
	 * Extract triangles strictly inside AABB [XMin..XMax, YMin..YMax, ZMin..ZMax] via 6 exact plane cuts.
	 * Exact port of extractCleanBoxRegion in CarVisuals.js (used for front & rear bumpers).
	 */
	void ExtractCleanBoxRegion(
		const FTriBucket& Src,
		double XMin, double XMax,
		double YMin, double YMax,
		double ZMin, double ZMax,
		FTriBucket& OutInside,
		FTriBucket& OutOutside);

	/**
	 * Merge coincident vertices that also share matching normals and UVs (tolerance 1e-6),
	 * preserving sharp edges and texture seams (port of BufferGeometryUtils.mergeVertices).
	 */
	FWeldedMesh WeldVertices(const FTriBucket& Bucket, double Tolerance = 1e-6);

	enum class EClassifiedPanel : uint8
	{
		None = 0,
		Hood,
		DoorFL,
		DoorFR,
		Seat
	};

	/**
	 * Union-Find connected-component classification of BMW E92 glTF meshes in rest space
	 * (exact port of classifyPanels in src/vehicle/BodyPanels.js).
	 */
	void ClassifyPanels(
		const TArray<FVector3d>& LocalPositions,
		const TArray<uint32>& Indices,
		const FString& LowerMatName,
		TArray<EClassifiedPanel>& OutFacePanels);

	FORCEINLINE double SmoothMetalBuckle(double X, double Y, double Z)
	{
		return FMath::Sin(X * 7.8 + Z * 6.8 + Y * 3.4) * 0.58
			+ FMath::Cos(X * 13.2 - Z * 10.6 + Y * 5.6) * 0.42;
	}
}
