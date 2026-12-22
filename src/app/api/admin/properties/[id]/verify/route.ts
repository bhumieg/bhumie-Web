import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';
import { verifyPropertyWithAi } from '@/lib/aiVerify';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * Allows Admin to re-run AI Property Verification on any existing listing.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthUser(req);
    if (!user || user.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, message: 'Forbidden. Admin access only.' },
        { status: 403 }
      );
    }

    const { id } = await params;
    const property = await prisma.property.findUnique({ where: { id } });

    if (!property) {
      return NextResponse.json(
        { success: false, message: 'Property not found.' },
        { status: 404 }
      );
    }

    const aiResult = await verifyPropertyWithAi({
      title: property.title,
      description: property.description || undefined,
      propertyType: property.propertyType,
      purpose: property.purpose,
      bhk: property.bhk,
      carpetArea: property.carpetArea,
      priceValue: property.priceValue,
      monthlyRent: property.monthlyRent,
      locality: property.locality,
      city: property.city,
      latitude: property.latitude,
      longitude: property.longitude,
      images: property.images,
      liveVerification: {
        method: (property.liveVerificationMethod as any) || 'NONE',
        videoUrl: property.liveVideoUrl,
        photoUrl: property.livePhotoUrl,
        hasDoc: Boolean(property.liveDocUrl),
        gpsLat: property.liveGpsLat,
        gpsLng: property.liveGpsLng,
        gpsAccuracy: property.liveGpsAccuracy,
        capturedAt: property.liveCapturedAt ? property.liveCapturedAt.toISOString() : null,
        watermarkText: property.liveWatermarkText,
      },
    });

    const isLiveMatched =
      (property.liveVerificationMethod === 'LIVE_VIDEO' ||
        property.liveVerificationMethod === 'LIVE_PHOTO') &&
      aiResult.locationDistanceKm !== null &&
      aiResult.locationDistanceKm <= 1.5;

    const updated = await prisma.property.update({
      where: { id },
      data: {
        aiVerificationStatus: aiResult.status,
        aiVerificationScore: aiResult.score,
        aiVerificationSummary: aiResult.summary,
        aiVerificationData: aiResult as any,
        aiVerifiedAt: new Date(aiResult.verifiedAt),
        liveLocationDistanceKm: aiResult.locationDistanceKm,
        liveVerified: property.liveVerified || isLiveMatched,
        verified: property.verified || (aiResult.status === 'VERIFIED' && isLiveMatched),
      },
    });

    const { liveDocUrl, ...safeProperty } = updated;

    return NextResponse.json({
      success: true,
      message: 'AI verification refreshed successfully.',
      verification: aiResult,
      property: {
        ...safeProperty,
        hasLiveDoc: Boolean(liveDocUrl),
      },
    });
  } catch (error: any) {
    console.error('Admin re-verify error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'AI re-verification failed.' },
      { status: 500 }
    );
  }
}
