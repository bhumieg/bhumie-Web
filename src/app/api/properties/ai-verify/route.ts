import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { verifyPropertyWithAi } from '@/lib/aiVerify';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function POST(req: NextRequest) {
  try {
    const user = await getAuthUser(req);
    if (!user) {
      return NextResponse.json(
        { success: false, message: 'Please log in to run AI property verification.' },
        { status: 401 }
      );
    }

    const body = await req.json();
    const result = await verifyPropertyWithAi({
      title: body.title,
      description: body.description,
      propertyType: body.propertyType,
      purpose: body.purpose,
      bhk: body.bhk,
      carpetArea: body.carpetArea,
      priceValue: body.priceValue,
      monthlyRent: body.monthlyRent,
      locality: body.locality,
      city: body.city,
      latitude: typeof body.latitude === 'number' ? body.latitude : null,
      longitude: typeof body.longitude === 'number' ? body.longitude : null,
      images: Array.isArray(body.images) ? body.images : [],
      imageMetrics: Array.isArray(body.imageMetrics) ? body.imageMetrics : [],
      liveVerification: body.liveVerification
        ? {
            method: body.liveVerification.method,
            videoUrl: body.liveVerification.videoUrl,
            photoUrl: body.liveVerification.photoUrl,
            hasDoc: Boolean(body.liveVerification.docPublicId || body.liveVerification.hasDoc),
            gpsLat:
              typeof body.liveVerification.gpsLat === 'number'
                ? body.liveVerification.gpsLat
                : null,
            gpsLng:
              typeof body.liveVerification.gpsLng === 'number'
                ? body.liveVerification.gpsLng
                : null,
            gpsAccuracy:
              typeof body.liveVerification.gpsAccuracy === 'number'
                ? body.liveVerification.gpsAccuracy
                : null,
            capturedAt: body.liveVerification.capturedAt || null,
            watermarkText: body.liveVerification.watermarkText || null,
          }
        : undefined,
    });

    return NextResponse.json({
      success: true,
      verification: result,
    });
  } catch (error: any) {
    console.error('AI verify error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'AI verification failed.' },
      { status: 500 }
    );
  }
}
