import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { createSignedUploadParams } from '@/lib/cloudinary';

export const dynamic = 'force-dynamic';

/**
 * Issues a short-lived signed Cloudinary upload signature so the browser can
 * upload live walkthrough videos (or large HD images) directly to Cloudinary CDN,
 * bypassing serverless request size limits.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getAuthUser(req);
    if (!user) {
      return NextResponse.json(
        { success: false, message: 'Please log in to upload verification media.' },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const resourceType: 'image' | 'video' = body.resourceType === 'video' ? 'video' : 'image';
    const isPrivate = Boolean(body.isPrivate) && resourceType === 'image';

    const folder = isPrivate
      ? 'bhumie/private_docs'
      : resourceType === 'video'
      ? 'bhumie/verifications'
      : 'bhumie/properties';

    const params = createSignedUploadParams({
      folder,
      resourceType,
      isPrivate,
    });

    return NextResponse.json({
      success: true,
      ...params,
    });
  } catch (error: any) {
    console.error('API /upload/signature error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to generate upload signature.' },
      { status: 500 }
    );
  }
}
