import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';
import { deleteFromCloudinary, extractCloudinaryPublicId } from '@/lib/cloudinary';

export const dynamic = 'force-dynamic';

/**
 * Deletes an unsaved uploaded asset (photo / live video / proof doc) from Cloudinary
 * when an owner or admin removes it BEFORE saving/publishing the listing.
 * Refuses to delete any asset still referenced in the database (unless called via PUT/DELETE property routes).
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getAuthUser(req);
    if (!user) {
      return NextResponse.json(
        { success: false, message: 'Authentication required.' },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const urlOrId: string | undefined = body.url || body.publicId;
    const resourceType: 'image' | 'video' | undefined =
      body.resourceType === 'video' ? 'video' : body.resourceType === 'image' ? 'image' : undefined;
    const isPrivate = Boolean(body.isPrivate);

    if (!urlOrId) {
      return NextResponse.json(
        { success: false, message: 'Asset URL or ID is required.' },
        { status: 400 }
      );
    }

    const asset = extractCloudinaryPublicId(urlOrId, {
      resourceType,
      type: isPrivate ? 'authenticated' : undefined,
    });

    if (!asset) {
      return NextResponse.json({
        success: true,
        status: 'skipped',
        message: 'External or protected asset skipped.',
      });
    }

    // Ensure no existing DB property or user profile still references this exact asset
    const [propRefs, userRefs] = await Promise.all([
      prisma.property.count({
        where: {
          OR: [
            { images: { has: urlOrId } },
            { videoUrl: { contains: asset.publicId } },
            { liveVideoUrl: { contains: asset.publicId } },
            { livePhotoUrl: { contains: asset.publicId } },
            { liveDocUrl: { contains: asset.publicId } },
          ],
        },
      }),
      prisma.user.count({
        where: {
          avatar: { contains: asset.publicId },
        },
      }),
    ]);

    if (propRefs > 0 || userRefs > 0) {
      return NextResponse.json({
        success: true,
        status: 'skipped',
        message: 'Asset is still referenced by a saved listing or profile.',
      });
    }

    const result = await deleteFromCloudinary(urlOrId, {
      resourceType: asset.resourceType,
      type: asset.type,
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error: any) {
    console.error('POST /api/upload/delete error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Could not remove asset.' },
      { status: 500 }
    );
  }
}
