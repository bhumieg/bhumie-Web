import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';
import {
  deleteCloudinaryAssets,
  findRemovedCloudinaryUrls,
  extractCloudinaryPublicId,
} from '@/lib/cloudinary';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthUser(req);
    if (!user || user.role !== 'ADMIN') {
      return NextResponse.json({ success: false, message: 'Forbidden. Admin only.' }, { status: 403 });
    }

    const { id } = await params;
    const property = await prisma.property.findUnique({
      where: { id },
      include: {
        owner: { select: { id: true, name: true, email: true, phone: true } },
        _count: { select: { inquiries: true, favorites: true } },
      },
    });

    if (!property) {
      return NextResponse.json({ success: false, message: 'Property not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, property });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error.message || 'Error fetching property' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthUser(req);
    if (!user || user.role !== 'ADMIN') {
      return NextResponse.json({ success: false, message: 'Forbidden. Admin only.' }, { status: 403 });
    }

    const { id } = await params;
    const existing = await prisma.property.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, message: 'Property not found' }, { status: 404 });
    }

    const body = await req.json();

    const dataToUpdate: any = {};

    // Basic details
    if (body.title !== undefined) dataToUpdate.title = body.title.trim();
    if (body.description !== undefined) dataToUpdate.description = body.description;
    if (body.propertyType !== undefined) dataToUpdate.propertyType = body.propertyType;
    if (body.purpose !== undefined) dataToUpdate.purpose = body.purpose;
    if (body.bhk !== undefined) dataToUpdate.bhk = body.bhk;
    if (body.carpetArea !== undefined) dataToUpdate.carpetArea = body.carpetArea ? parseInt(body.carpetArea) : null;
    if (body.furnishing !== undefined) dataToUpdate.furnishing = body.furnishing;

    // Pricing
    if (body.monthlyRent !== undefined) dataToUpdate.monthlyRent = body.monthlyRent ? parseFloat(body.monthlyRent) : null;
    if (body.securityDeposit !== undefined) dataToUpdate.securityDeposit = body.securityDeposit ? parseFloat(body.securityDeposit) : null;
    if (body.maintenance !== undefined) dataToUpdate.maintenance = body.maintenance ? parseFloat(body.maintenance) : null;
    if (body.priceValue !== undefined || body.monthlyRent !== undefined) {
      const priceVal = body.priceValue ? parseFloat(body.priceValue) : (body.monthlyRent ? parseFloat(body.monthlyRent) : 0);
      dataToUpdate.priceValue = priceVal;
      const purpose = body.purpose || 'RENT';
      dataToUpdate.priceDisplay = purpose === 'RENT'
        ? `₹${priceVal.toLocaleString('en-IN')} /month`
        : `₹${priceVal.toLocaleString('en-IN')}`;
    }

    // Specifications & Location
    if (body.bedrooms !== undefined) dataToUpdate.bedrooms = parseInt(body.bedrooms) || 1;
    if (body.bathrooms !== undefined) dataToUpdate.bathrooms = parseInt(body.bathrooms) || 1;
    if (body.floor !== undefined) dataToUpdate.floor = body.floor;
    if (body.totalFloors !== undefined) dataToUpdate.totalFloors = body.totalFloors;
    if (body.balconies !== undefined) dataToUpdate.balconies = parseInt(body.balconies) || 0;
    if (body.hasLift !== undefined) dataToUpdate.hasLift = Boolean(body.hasLift);
    if (body.roadWidth !== undefined) dataToUpdate.roadWidth = body.roadWidth;
    if (body.address !== undefined) dataToUpdate.address = body.address;
    if (body.locality !== undefined) dataToUpdate.locality = body.locality;
    if (body.city !== undefined) dataToUpdate.city = body.city;
    if (body.state !== undefined) dataToUpdate.state = body.state;

    // Media & Amenities
    if (body.images !== undefined && Array.isArray(body.images)) dataToUpdate.images = body.images;
    if (body.amenities !== undefined && Array.isArray(body.amenities)) dataToUpdate.amenities = body.amenities;

    // Toggles & Status
    if (body.verified !== undefined) dataToUpdate.verified = Boolean(body.verified);
    if (body.featured !== undefined) dataToUpdate.featured = Boolean(body.featured);
    if (body.status !== undefined) dataToUpdate.status = body.status;
    if (body.liveVerified !== undefined) dataToUpdate.liveVerified = Boolean(body.liveVerified);
    if (body.aiVerificationStatus !== undefined) {
      dataToUpdate.aiVerificationStatus = body.aiVerificationStatus;
      if (body.aiVerificationStatus === 'VERIFIED') {
        dataToUpdate.verified = true;
        if (body.liveVerified === undefined) dataToUpdate.liveVerified = true;
      }
      dataToUpdate.aiVerifiedAt = new Date();
    }
    if (body.aiVerificationSummary !== undefined) {
      dataToUpdate.aiVerificationSummary = body.aiVerificationSummary;
    }

    // Owner info
    if (body.ownerName !== undefined) dataToUpdate.ownerName = body.ownerName;
    if (body.ownerEmail !== undefined) dataToUpdate.ownerEmail = body.ownerEmail;
    if (body.ownerPhone !== undefined) dataToUpdate.ownerPhone = body.ownerPhone;

    const updated = await prisma.property.update({
      where: { id },
      data: dataToUpdate,
    });

    // Clean up removed images / replaced media from Cloudinary
    const assetsToDelete: Array<string | { url: string; resourceType?: 'image' | 'video'; type?: 'upload' | 'authenticated' }> = [];
    if (body.images !== undefined && Array.isArray(body.images)) {
      assetsToDelete.push(...findRemovedCloudinaryUrls(existing.images || [], body.images));
    }
    if (
      body.videoUrl !== undefined &&
      existing.videoUrl &&
      extractCloudinaryPublicId(existing.videoUrl)?.publicId !==
        extractCloudinaryPublicId(body.videoUrl)?.publicId
    ) {
      assetsToDelete.push({ url: existing.videoUrl, resourceType: 'video' });
    }
    if (
      body.liveVideoUrl !== undefined &&
      existing.liveVideoUrl &&
      extractCloudinaryPublicId(existing.liveVideoUrl)?.publicId !==
        extractCloudinaryPublicId(body.liveVideoUrl)?.publicId
    ) {
      assetsToDelete.push({ url: existing.liveVideoUrl, resourceType: 'video' });
    }
    if (
      body.livePhotoUrl !== undefined &&
      existing.livePhotoUrl &&
      extractCloudinaryPublicId(existing.livePhotoUrl)?.publicId !==
        extractCloudinaryPublicId(body.livePhotoUrl)?.publicId
    ) {
      assetsToDelete.push({ url: existing.livePhotoUrl, resourceType: 'image' });
    }
    if (
      body.liveDocUrl !== undefined &&
      existing.liveDocUrl &&
      extractCloudinaryPublicId(existing.liveDocUrl, { type: 'authenticated' })?.publicId !==
        extractCloudinaryPublicId(body.liveDocUrl, { type: 'authenticated' })?.publicId
    ) {
      assetsToDelete.push({ url: existing.liveDocUrl, resourceType: 'image', type: 'authenticated' });
    }

    const cleanup =
      assetsToDelete.length > 0 ? await deleteCloudinaryAssets(assetsToDelete) : null;

    const { liveDocUrl: _privateDoc, ...safeUpdated } = updated;

    return NextResponse.json({
      success: true,
      message: 'Property updated successfully by Admin',
      property: {
        ...safeUpdated,
        hasLiveDoc: Boolean(_privateDoc),
      },
      mediaCleanup: cleanup,
    });
  } catch (error: any) {
    console.error('admin update property error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Error updating property' },
      { status: 500 }
    );
  }
}

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return PATCH(req, context);
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthUser(req);
    if (!user || user.role !== 'ADMIN') {
      return NextResponse.json({ success: false, message: 'Forbidden. Admin only.' }, { status: 403 });
    }

    const { id } = await params;
    const existing = await prisma.property.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, message: 'Property not found' }, { status: 404 });
    }

    await prisma.property.delete({ where: { id } });

    const cleanup = await deleteCloudinaryAssets([
      ...(existing.images || []),
      existing.videoUrl ? { url: existing.videoUrl, resourceType: 'video' } : null,
      existing.liveVideoUrl ? { url: existing.liveVideoUrl, resourceType: 'video' } : null,
      existing.livePhotoUrl ? { url: existing.livePhotoUrl, resourceType: 'image' } : null,
      existing.liveDocUrl
        ? { url: existing.liveDocUrl, resourceType: 'image', type: 'authenticated' }
        : null,
    ]);

    return NextResponse.json({
      success: true,
      message: 'Property and its media deleted by Admin',
      mediaCleanup: cleanup,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error.message || 'Error deleting property' },
      { status: 500 }
    );
  }
}
