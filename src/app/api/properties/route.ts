import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';
import { getOptimizedImageUrl } from '@/lib/cloudinaryUrl';
import { verifyPropertyWithAi } from '@/lib/aiVerify';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const WORKSPACE_TYPES = ['Office', 'Shop', 'Workspace', 'Co-working'];
const RESIDENTIAL_TYPES = ['Flat', 'House', 'Room', 'PG'];

function deriveListingCategory(propertyType: string, explicit?: string): string {
  if (explicit === 'WORKSPACE' || explicit === 'COMMERCIAL' || explicit === 'RESIDENTIAL') {
    return explicit;
  }
  return WORKSPACE_TYPES.includes(propertyType) ? 'WORKSPACE' : 'RESIDENTIAL';
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);

    const search = searchParams.get('search') || '';
    const city = searchParams.get('city') || '';
    const locality = searchParams.get('locality') || '';
    const propertyType = searchParams.get('propertyType') || '';
    const purpose = searchParams.get('purpose') || ''; // RENT or SALE
    const category = (searchParams.get('category') || '').toUpperCase(); // WORKSPACE, RESIDENTIAL, COMMERCIAL
    const bhk = searchParams.get('bhk') || '';
    const furnishing = searchParams.get('furnishing') || '';
    const floor = searchParams.get('floor') || '';
    const balconies = searchParams.get('balconies') ? parseInt(searchParams.get('balconies')!) : undefined;
    const hasLift = searchParams.get('hasLift') === 'true';
    const aiVerified = searchParams.get('aiVerified') === 'true';
    const liveVerified = searchParams.get('liveVerified') === 'true';
    const minPrice = searchParams.get('minPrice') ? parseFloat(searchParams.get('minPrice')!) : undefined;
    const maxPrice = searchParams.get('maxPrice') ? parseFloat(searchParams.get('maxPrice')!) : undefined;
    const featured = searchParams.get('featured') === 'true';
    const lat = searchParams.get('lat') ? parseFloat(searchParams.get('lat')!) : undefined;
    const lng = searchParams.get('lng') ? parseFloat(searchParams.get('lng')!) : undefined;
    const radius = searchParams.get('radius') ? parseFloat(searchParams.get('radius')!) : 35;
    const sortBy = searchParams.get('sortBy') || 'newest';
    const page = Math.max(1, parseInt(searchParams.get('page') || '1'));
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get('limit') || '20')));
    const skip = (page - 1) * limit;

    const andConditions: any[] = [{ status: 'ACTIVE' }];

    if (lat !== undefined && lng !== undefined && !isNaN(lat) && !isNaN(lng)) {
      const latDelta = radius / 111;
      const lngDelta = radius / (111 * Math.cos((lat * Math.PI) / 180));
      andConditions.push({
        latitude: { gte: lat - latDelta, lte: lat + latDelta },
        longitude: { gte: lng - lngDelta, lte: lng + lngDelta },
      });
    }

    if (city) {
      andConditions.push({ city: { contains: city, mode: 'insensitive' } });
    }

    if (locality) {
      andConditions.push({ locality: { contains: locality, mode: 'insensitive' } });
    }

    if (propertyType && propertyType !== 'All') {
      andConditions.push({ propertyType: { equals: propertyType, mode: 'insensitive' } });
    }

    if (category === 'WORKSPACE' || category === 'COMMERCIAL') {
      andConditions.push({
        OR: [
          { listingCategory: { in: ['WORKSPACE', 'COMMERCIAL'] } },
          { propertyType: { in: WORKSPACE_TYPES } },
        ],
      });
    } else if (category === 'RESIDENTIAL') {
      andConditions.push({
        OR: [
          { listingCategory: 'RESIDENTIAL' },
          { propertyType: { in: RESIDENTIAL_TYPES } },
        ],
      });
    }

    if (purpose && (purpose === 'RENT' || purpose === 'SALE')) {
      andConditions.push({ purpose });
    }

    if (bhk && bhk !== 'All') {
      andConditions.push({ bhk });
    }

    if (furnishing && furnishing !== 'All') {
      if (furnishing === 'Fully Furnished' || furnishing === 'Furnished') {
        andConditions.push({ furnishing: { in: ['Fully Furnished', 'Furnished'] } });
      } else {
        andConditions.push({ furnishing });
      }
    }

    if (floor && floor !== 'All') {
      if (floor.toLowerCase().includes('ground')) {
        andConditions.push({ floor: { contains: 'Ground', mode: 'insensitive' } });
      } else {
        andConditions.push({ floor: { contains: floor, mode: 'insensitive' } });
      }
    }

    if (balconies !== undefined && balconies > 0) {
      andConditions.push({ balconies: { gte: balconies } });
    }

    if (hasLift) {
      andConditions.push({
        OR: [{ hasLift: true }, { amenities: { has: 'Lift' } }],
      });
    }

    if (aiVerified) {
      andConditions.push({ aiVerificationStatus: 'VERIFIED' });
    }

    if (liveVerified) {
      andConditions.push({ liveVerified: true });
    }

    if (featured) {
      andConditions.push({ featured: true });
    }

    if (minPrice !== undefined || maxPrice !== undefined) {
      const priceCond: any = {};
      if (minPrice !== undefined) priceCond.gte = minPrice;
      if (maxPrice !== undefined) priceCond.lte = maxPrice;
      andConditions.push({ priceValue: priceCond });
    }

    if (search.trim()) {
      const q = search.trim();
      andConditions.push({
        OR: [
          { title: { contains: q, mode: 'insensitive' } },
          { locality: { contains: q, mode: 'insensitive' } },
          { city: { contains: q, mode: 'insensitive' } },
          { address: { contains: q, mode: 'insensitive' } },
          { description: { contains: q, mode: 'insensitive' } },
          { propertyType: { contains: q, mode: 'insensitive' } },
        ],
      });
    }

    const where = andConditions.length === 1 ? andConditions[0] : { AND: andConditions };

    let orderBy: any = { createdAt: 'desc' };
    if (sortBy === 'priceAsc') orderBy = { priceValue: 'asc' };
    else if (sortBy === 'priceDesc') orderBy = { priceValue: 'desc' };
    else if (sortBy === 'verified') orderBy = [{ liveVerified: 'desc' }, { aiVerificationScore: 'desc' }, { createdAt: 'desc' }];

    const [total, properties] = await Promise.all([
      prisma.property.count({ where }),
      prisma.property.findMany({
        where,
        orderBy,
        skip,
        take: limit,
        // Explicitly select public fields (never expose private liveDocUrl!)
        select: {
          id: true,
          title: true,
          propertyType: true,
          purpose: true,
          listingCategory: true,
          directBookable: true,
          bhk: true,
          carpetArea: true,
          furnishing: true,
          priceValue: true,
          priceDisplay: true,
          bedrooms: true,
          bathrooms: true,
          floor: true,
          totalFloors: true,
          balconies: true,
          hasLift: true,
          roadWidth: true,
          locality: true,
          city: true,
          state: true,
          latitude: true,
          longitude: true,
          images: true,
          verified: true,
          featured: true,
          status: true,
          aiVerificationStatus: true,
          aiVerificationScore: true,
          liveVerificationMethod: true,
          liveVerified: true,
          createdAt: true,
        },
      }),
    ]);

    const res = NextResponse.json({
      success: true,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      properties,
    });

    if (!search && !city && !locality && !aiVerified && !liveVerified) {
      res.headers.set('Cache-Control', 'public, s-maxage=20, stale-while-revalidate=60');
    }

    return res;
  } catch (error: any) {
    console.error('get properties error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to fetch properties' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getAuthUser(req);
    if (!user) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized. Please login to post a property.' },
        { status: 401 }
      );
    }

    const body = await req.json();
    const {
      title,
      description,
      propertyType = 'Flat',
      purpose = 'RENT',
      listingCategory,
      directBookable = true,
      bhk = '2 BHK',
      carpetArea,
      furnishing = 'Semi Furnished',
      monthlyRent,
      securityDeposit,
      maintenance,
      otherCharges,
      priceValue,
      bedrooms = 2,
      bathrooms = 2,
      floor,
      totalFloors,
      balconies = 0,
      hasLift = false,
      roadWidth,
      availableFrom,
      ageOfProperty,
      address,
      locality = 'Sector 62',
      city = 'Noida',
      state = 'Uttar Pradesh',
      pincode,
      latitude,
      longitude,
      images = [],
      videoUrl,
      amenities = [],
      ownerPhone,
      imageMetrics = [],
      liveVerification,
    } = body;

    if (!title || !title.trim()) {
      return NextResponse.json(
        { success: false, message: 'Property title is required' },
        { status: 400 }
      );
    }

    if (!Array.isArray(images) || images.filter((u: any) => typeof u === 'string' && u.trim()).length < 3) {
      return NextResponse.json(
        { success: false, message: 'Please upload at least 3 property photos to publish your listing.' },
        { status: 400 }
      );
    }

    const finalPriceValue = priceValue
      ? parseFloat(priceValue)
      : monthlyRent
      ? parseFloat(monthlyRent)
      : 0;
    const finalPriceDisplay =
      purpose === 'RENT'
        ? `₹${finalPriceValue.toLocaleString('en-IN')} /month`
        : `₹${finalPriceValue.toLocaleString('en-IN')}`;

    const finalLat = latitude !== undefined && latitude !== null ? parseFloat(latitude) : 28.628;
    const finalLng = longitude !== undefined && longitude !== null ? parseFloat(longitude) : 77.3649;

    // Optimize & subtly enhance uploaded Cloudinary property photos for crisp, fast rendering
    const propertyImages =
      Array.isArray(images) && images.length > 0
        ? images.map((img: string) =>
            getOptimizedImageUrl(img, 1400, {
              quality: 'auto:good',
              enhance: true,
              format: 'auto',
              crop: 'limit',
            })
          )
        : [];

    // Extract sanitized live verification submission (always re-verified server-side!)
    const liveMethod =
      liveVerification?.method === 'LIVE_VIDEO' ||
      liveVerification?.method === 'LIVE_PHOTO' ||
      liveVerification?.method === 'GPS_DOC'
        ? liveVerification.method
        : 'NONE';

    const liveVideoUrl =
      liveMethod === 'LIVE_VIDEO' && typeof liveVerification?.videoUrl === 'string'
        ? liveVerification.videoUrl.trim()
        : null;
    const livePhotoUrl =
      (liveMethod === 'LIVE_PHOTO' || liveMethod === 'LIVE_VIDEO') &&
      typeof liveVerification?.photoUrl === 'string'
        ? liveVerification.photoUrl.trim()
        : null;
    const liveDocUrl =
      liveMethod === 'GPS_DOC' && typeof liveVerification?.docPublicId === 'string'
        ? liveVerification.docPublicId.trim()
        : null;
    const liveGpsLat =
      typeof liveVerification?.gpsLat === 'number' && !isNaN(liveVerification.gpsLat)
        ? liveVerification.gpsLat
        : null;
    const liveGpsLng =
      typeof liveVerification?.gpsLng === 'number' && !isNaN(liveVerification.gpsLng)
        ? liveVerification.gpsLng
        : null;
    const liveGpsAccuracy =
      typeof liveVerification?.gpsAccuracy === 'number' && !isNaN(liveVerification.gpsAccuracy)
        ? liveVerification.gpsAccuracy
        : null;
    const liveCapturedAt =
      liveVerification?.capturedAt && !isNaN(Date.parse(liveVerification.capturedAt))
        ? new Date(liveVerification.capturedAt)
        : null;
    const liveWatermarkText =
      typeof liveVerification?.watermarkText === 'string'
        ? liveVerification.watermarkText.slice(0, 180)
        : null;

    // Server-side AI & Live Location Verification (client cannot spoof VERIFIED status!)
    const aiResult = await verifyPropertyWithAi({
      title: title.trim(),
      description: description?.trim(),
      propertyType,
      purpose: purpose === 'SALE' ? 'SALE' : 'RENT',
      bhk,
      carpetArea,
      priceValue: finalPriceValue,
      locality: locality.trim(),
      city: city.trim(),
      latitude: finalLat,
      longitude: finalLng,
      images: propertyImages,
      imageMetrics: Array.isArray(imageMetrics) ? imageMetrics : [],
      liveVerification: {
        method: liveMethod,
        videoUrl: liveVideoUrl,
        photoUrl: livePhotoUrl,
        hasDoc: Boolean(liveDocUrl),
        gpsLat: liveGpsLat,
        gpsLng: liveGpsLng,
        gpsAccuracy: liveGpsAccuracy,
        capturedAt: liveCapturedAt ? liveCapturedAt.toISOString() : null,
        watermarkText: liveWatermarkText,
      },
    });

    const isLiveLocationMatched =
      (liveMethod === 'LIVE_VIDEO' || liveMethod === 'LIVE_PHOTO') &&
      aiResult.locationDistanceKm !== null &&
      aiResult.locationDistanceKm <= 1.5;

    const resolvedCategory = deriveListingCategory(propertyType, listingCategory);

    const newProperty = await prisma.property.create({
      data: {
        title: title.trim(),
        description:
          description?.trim() ||
          `Beautiful ${bhk} ${propertyType} available in ${locality}, ${city}.`,
        propertyType,
        purpose: purpose === 'SALE' ? 'SALE' : 'RENT',
        listingCategory: resolvedCategory,
        directBookable: Boolean(directBookable),
        bhk,
        carpetArea: carpetArea ? parseInt(carpetArea) : null,
        furnishing,
        monthlyRent: monthlyRent ? parseFloat(monthlyRent) : null,
        securityDeposit: securityDeposit ? parseFloat(securityDeposit) : null,
        maintenance: maintenance ? parseFloat(maintenance) : null,
        otherCharges: otherCharges || null,
        priceValue: finalPriceValue,
        priceDisplay: finalPriceDisplay,
        bedrooms: parseInt(bedrooms) || 1,
        bathrooms: parseInt(bathrooms) || 1,
        floor: floor || '2nd Floor',
        totalFloors: totalFloors || null,
        balconies: balconies !== undefined ? parseInt(balconies) : 0,
        hasLift: Boolean(hasLift),
        roadWidth: roadWidth?.trim() || null,
        availableFrom: availableFrom || 'Immediate',
        ageOfProperty: ageOfProperty || '0-1 Year',
        address: address || `${locality}, ${city}`,
        locality: locality.trim(),
        city: city.trim(),
        state: state?.trim() || 'Delhi-NCR',
        pincode: pincode || null,
        latitude: finalLat,
        longitude: finalLng,
        images: propertyImages,
        videoUrl: videoUrl || null,
        amenities: Array.isArray(amenities) ? amenities : [],
        verified: aiResult.status === 'VERIFIED' && isLiveLocationMatched,
        featured: false,
        status: 'ACTIVE',
        // Verification persistence
        aiVerificationStatus: aiResult.status,
        aiVerificationScore: aiResult.score,
        aiVerificationSummary: aiResult.summary,
        aiVerificationData: aiResult as any,
        aiVerifiedAt: new Date(aiResult.verifiedAt),
        liveVerificationMethod: liveMethod,
        liveVerified: isLiveLocationMatched,
        liveVideoUrl,
        livePhotoUrl,
        liveDocUrl,
        liveGpsLat,
        liveGpsLng,
        liveGpsAccuracy,
        liveLocationDistanceKm: aiResult.locationDistanceKm,
        liveCapturedAt,
        liveWatermarkText,
        // Owner metadata
        ownerId: user.id,
        ownerName: user.name || 'Owner',
        ownerEmail: user.email,
        ownerPhone: ownerPhone || user.phone || '+91 98765 43210',
      },
    });

    // Promote user to OWNER role on first listing if currently USER
    if (user.role === 'USER') {
      await prisma.user
        .update({
          where: { id: user.id },
          data: { role: 'OWNER' },
        })
        .catch(() => {});
    }

    // Never return private liveDocUrl in response
    const { liveDocUrl: _privateDoc, ...publicProperty } = newProperty;

    return NextResponse.json({
      success: true,
      message:
        aiResult.status === 'VERIFIED'
          ? 'Property published & AI + Live Location Verified!'
          : 'Property published and submitted for verification review.',
      property: {
        ...publicProperty,
        hasLiveDoc: Boolean(_privateDoc),
      },
      verification: aiResult,
    });
  } catch (error: any) {
    console.error('create property error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to create property' },
      { status: 500 }
    );
  }
}
