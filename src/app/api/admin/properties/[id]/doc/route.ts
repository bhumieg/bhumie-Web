import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';
import { getSignedPrivateDocumentUrl } from '@/lib/cloudinary';

export const dynamic = 'force-dynamic';

/**
 * Admin-only endpoint that generates a short-lived signed URL for viewing
 * a private ownership/utility bill proof document stored in Cloudinary.
 */
export async function GET(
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
    const property = await prisma.property.findUnique({
      where: { id },
      select: { id: true, liveDocUrl: true },
    });

    if (!property || !property.liveDocUrl) {
      return NextResponse.json(
        { success: false, message: 'No verification document found for this property.' },
        { status: 404 }
      );
    }

    const signedUrl = getSignedPrivateDocumentUrl(property.liveDocUrl);

    return NextResponse.json({
      success: true,
      signedUrl,
      expiresInSeconds: 300,
    });
  } catch (error: any) {
    console.error('Admin doc view error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Could not generate document link.' },
      { status: 500 }
    );
  }
}
