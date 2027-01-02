import { getOptimizedImageUrl, getVideoPosterUrl, haversineDistanceKm } from './cloudinaryUrl';
import type { ImageQualityMetrics } from './imageCompression';

export interface LiveVerificationInput {
  method?: 'LIVE_VIDEO' | 'LIVE_PHOTO' | 'GPS_DOC' | 'NONE' | null;
  videoUrl?: string | null;
  photoUrl?: string | null;
  hasDoc?: boolean;
  gpsLat?: number | null;
  gpsLng?: number | null;
  gpsAccuracy?: number | null;
  capturedAt?: string | null;
  watermarkText?: string | null;
}

export interface PropertyAiVerifyInput {
  title?: string;
  description?: string;
  propertyType?: string;
  purpose?: string;
  bhk?: string;
  carpetArea?: number | string | null;
  priceValue?: number | string | null;
  monthlyRent?: number | string | null;
  locality?: string;
  city?: string;
  latitude?: number | null;
  longitude?: number | null;
  images?: string[];
  imageMetrics?: ImageQualityMetrics[];
  liveVerification?: LiveVerificationInput;
}

export interface AiCheckItem {
  id: string;
  label: string;
  status: 'PASS' | 'WARN' | 'FAIL';
  detail: string;
}

export interface GeminiVisionAnalysis {
  isRealProperty: boolean;
  propertyTypeMatch: boolean;
  imageQualityScore: number;
  possibleWatermarkOrStock: boolean;
  detectedFeatures: string[];
  suspiciousFlags: string[];
  aiSummary: string;
  recommendation: 'APPROVE' | 'NEEDS_REVIEW' | 'REJECT';
}

export interface AiVerificationResult {
  status: 'VERIFIED' | 'NEEDS_REVIEW' | 'REJECTED';
  score: number;
  engine: 'GEMINI_VISION_AI' | 'LOCAL_QUALITY_AND_GPS';
  summary: string;
  locationDistanceKm: number | null;
  checks: AiCheckItem[];
  detectedFeatures: string[];
  suggestions: string[];
  visionAnalysis?: GeminiVisionAnalysis | null;
  verifiedAt: string;
}

const TRUSTED_IMAGE_HOSTS = new Set(['res.cloudinary.com', 'images.unsplash.com']);

function isSafeTrustedImageUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && TRUSTED_IMAGE_HOSTS.has(parsed.hostname);
  } catch {
    return false;
  }
}

async function fetchImageAsInlinePart(url: string): Promise<{ mimeType: string; data: string } | null> {
  if (!isSafeTrustedImageUrl(url)) return null;
  try {
    // Request a compact 768px optimized copy for fast Vision AI evaluation
    const compactUrl = getOptimizedImageUrl(url, 768, { quality: 'auto:good', format: 'jpg' });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(compactUrl, { signal: controller.signal });
    clearTimeout(timer);

    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) return null;

    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength > 4 * 1024 * 1024) return null;

    return {
      mimeType: contentType.split(';')[0],
      data: Buffer.from(arrayBuf).toString('base64'),
    };
  } catch {
    return null;
  }
}

async function runGeminiVisionAnalysis(
  input: PropertyAiVerifyInput,
  candidateImageUrls: string[]
): Promise<GeminiVisionAnalysis | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || candidateImageUrls.length === 0) {
    return null;
  }

  try {
    const urlsToInspect = candidateImageUrls.slice(0, 3);
    const parts = (await Promise.all(urlsToInspect.map((u) => fetchImageAsInlinePart(u)))).filter(
      Boolean
    ) as Array<{ mimeType: string; data: string }>;

    if (parts.length === 0) return null;

    const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent`;

    const prompt = [
      'You are a strict real-estate property verification AI for an Indian property marketplace (Bhumie).',
      `Listing claims: Type="${input.propertyType || 'Property'}", Purpose="${input.purpose || 'RENT'}", Title="${input.title || ''}", Locality="${input.locality || ''}, ${input.city || ''}".`,
      'Inspect the attached photo(s) carefully. Check if they show a genuine real estate property (flat, house, room, PG, shop, office, or workspace), whether they match the claimed property type, photo clarity/lighting, and whether any look like stock photos, screenshots, AI-generated fakes, watermarks, memes, or non-property images.',
      'Respond ONLY with a valid JSON object matching this exact schema:',
      '{"isRealProperty":boolean,"propertyTypeMatch":boolean,"imageQualityScore":number,"possibleWatermarkOrStock":boolean,"detectedFeatures":string[],"suspiciousFlags":string[],"aiSummary":string,"recommendation":"APPROVE"|"NEEDS_REVIEW"|"REJECT"}',
    ].join('\n');

    const body = {
      contents: [
        {
          role: 'user',
          parts: [
            { text: prompt },
            ...parts.map((p) => ({
              inline_data: {
                mime_type: p.mimeType,
                data: p.data,
              },
            })),
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      console.warn('Gemini Vision API returned non-OK:', res.status);
      return null;
    }

    const data = await res.json();
    const text: string | undefined = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return null;

    const cleaned = text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(cleaned);

    return {
      isRealProperty: Boolean(parsed.isRealProperty),
      propertyTypeMatch: Boolean(parsed.propertyTypeMatch),
      imageQualityScore: Math.max(0, Math.min(100, Number(parsed.imageQualityScore) || 0)),
      possibleWatermarkOrStock: Boolean(parsed.possibleWatermarkOrStock),
      detectedFeatures: Array.isArray(parsed.detectedFeatures)
        ? parsed.detectedFeatures.slice(0, 8).map(String)
        : [],
      suspiciousFlags: Array.isArray(parsed.suspiciousFlags)
        ? parsed.suspiciousFlags.slice(0, 8).map(String)
        : [],
      aiSummary: String(parsed.aiSummary || 'Vision AI inspection completed.'),
      recommendation:
        parsed.recommendation === 'APPROVE' ||
        parsed.recommendation === 'REJECT' ||
        parsed.recommendation === 'NEEDS_REVIEW'
          ? parsed.recommendation
          : 'NEEDS_REVIEW',
    };
  } catch (err) {
    console.warn('Gemini Vision verification skipped due to error:', err);
    return null;
  }
}

/**
 * Runs multi-layer property verification:
 * 1. Cloudinary asset validity, photo count & duplicate detection
 * 2. Client-measured pixel sharpness, brightness, contrast & resolution analysis
 * 3. Server-side Haversine GPS distance check for live video / live photo shoots
 * 4. Optional Google Gemini Vision AI inspection (automatically active when GEMINI_API_KEY is set)
 */
export async function verifyPropertyWithAi(
  input: PropertyAiVerifyInput
): Promise<AiVerificationResult> {
  const checks: AiCheckItem[] = [];
  const suggestions: string[] = [];
  let score = 0;

  const images = Array.isArray(input.images) ? input.images.filter((u) => typeof u === 'string' && u.trim()) : [];
  const uniqueImages = Array.from(new Set(images));
  const metrics = Array.isArray(input.imageMetrics) ? input.imageMetrics : [];
  const live = input.liveVerification || {};

  // 1. Photo count & uniqueness (max 20 pts)
  if (images.length === 0) {
    checks.push({
      id: 'photo_count',
      label: 'Property Photos',
      status: 'FAIL',
      detail: 'No property photos uploaded yet.',
    });
    suggestions.push('Upload at least 2 clear property photos for verification.');
  } else if (uniqueImages.length < images.length) {
    score += 8;
    checks.push({
      id: 'photo_count',
      label: 'Property Photos',
      status: 'WARN',
      detail: `${images.length} photos added, but duplicate URLs detected.`,
    });
    suggestions.push('Remove duplicate photos and add different angles of the property.');
  } else if (images.length >= 3) {
    score += 20;
    checks.push({
      id: 'photo_count',
      label: 'Property Photos',
      status: 'PASS',
      detail: `${images.length} unique property photos uploaded via CDN.`,
    });
  } else {
    score += 14;
    checks.push({
      id: 'photo_count',
      label: 'Property Photos',
      status: 'WARN',
      detail: `${images.length} photo(s) uploaded. Minimum 3 clear photos are required to continue.`,
    });
    suggestions.push(`Add ${Math.max(1, 3 - images.length)} more photo(s) (rooms, kitchen/desk area, exterior/road).`);
  }

  // 2. Cloudinary Optimization Check (max 10 pts)
  const cloudinaryCount = uniqueImages.filter((u) => u.includes('res.cloudinary.com')).length;
  if (uniqueImages.length > 0 && cloudinaryCount === uniqueImages.length) {
    score += 10;
    checks.push({
      id: 'cloudinary_cdn',
      label: 'Photo Optimization',
      status: 'PASS',
      detail: 'All photos are enhanced & optimized for fast loading.',
    });
  } else if (cloudinaryCount > 0) {
    score += 6;
    checks.push({
      id: 'cloudinary_cdn',
      label: 'Photo Optimization',
      status: 'WARN',
      detail: `${cloudinaryCount}/${uniqueImages.length} photos uploaded & optimized directly.`,
    });
  } else if (uniqueImages.length > 0) {
    score += 3;
    checks.push({
      id: 'cloudinary_cdn',
      label: 'Photo Optimization',
      status: 'WARN',
      detail: 'External photo links used instead of direct device upload.',
    });
    suggestions.push('Upload photos directly from your device for automatic enhancement & faster loading.');
  }

  // 3. Pixel-level Image Quality & Perceptual Duplicate Check (max 20 pts)
  if (metrics.length > 0) {
    const avgQuality = Math.round(metrics.reduce((acc, m) => acc + (m.qualityScore || 0), 0) / metrics.length);
    const uniqueHashes = new Set(metrics.map((m) => m.contentHash).filter(Boolean));
    const hasDuplicatePixels = uniqueHashes.size < metrics.length;
    const blurryCount = metrics.filter((m) => m.sharpness < 80).length;
    const darkCount = metrics.filter((m) => m.brightness < 50).length;

    const qualityPoints = Math.round((avgQuality / 100) * (hasDuplicatePixels ? 14 : 20));
    score += qualityPoints;

    if (hasDuplicatePixels) {
      checks.push({
        id: 'image_quality',
        label: 'Clarity, Lighting & Uniqueness',
        status: 'WARN',
        detail: `Avg quality ${avgQuality}/100, duplicate-looking photo detected.`,
      });
      suggestions.push('Avoid uploading the same photo twice.');
    } else if (avgQuality >= 75 && blurryCount === 0 && darkCount === 0) {
      checks.push({
        id: 'image_quality',
        label: 'Clarity, Lighting & Uniqueness',
        status: 'PASS',
        detail: `Crisp HD photos (avg quality ${avgQuality}/100, good lighting & sharpness).`,
      });
    } else {
      checks.push({
        id: 'image_quality',
        label: 'Clarity, Lighting & Uniqueness',
        status: 'WARN',
        detail: `Avg quality ${avgQuality}/100${blurryCount ? ` (${blurryCount} blurry)` : ''}${darkCount ? ` (${darkCount} dark)` : ''}.`,
      });
      if (blurryCount > 0) suggestions.push('Retake blurry photo(s) with a steady camera.');
      if (darkCount > 0) suggestions.push('Turn on lights or open curtains for brighter rooms.');
    }
  } else if (uniqueImages.length > 0) {
    score += 12;
    checks.push({
      id: 'image_quality',
      label: 'Image Quality Check',
      status: 'WARN',
      detail: 'Basic asset check passed (upload from device for full sharpness & lighting scan).',
    });
  }

  // 4. Listing Data Completeness & Price Sanity (max 15 pts)
  const price = Number(input.priceValue || input.monthlyRent || 0);
  const hasTitle = Boolean(input.title && input.title.trim().length >= 8);
  const hasLocation = Boolean(input.locality?.trim() && input.city?.trim());
  const validPrice = price >= 500;

  if (hasTitle && hasLocation && validPrice) {
    score += 15;
    checks.push({
      id: 'listing_data',
      label: 'Listing Details & Price Sanity',
      status: 'PASS',
      detail: `Complete listing metadata for ${input.propertyType || 'Property'} in ${input.locality}, ${input.city}.`,
    });
  } else {
    score += hasLocation ? 8 : 4;
    checks.push({
      id: 'listing_data',
      label: 'Listing Details & Price Sanity',
      status: 'WARN',
      detail: !validPrice
        ? 'Price/rent looks unrealistically low or missing.'
        : 'Add a descriptive title and full locality details.',
    });
    if (!validPrice) suggestions.push('Enter a valid monthly rent or sale price.');
  }

  // 5. Live Location & Video/Photo Verification (max 35 pts)
  let locationDistanceKm: number | null = null;
  let liveMismatch = false;
  let isLiveStrongMatch = false;

  const pinLat = typeof input.latitude === 'number' ? input.latitude : null;
  const pinLng = typeof input.longitude === 'number' ? input.longitude : null;
  const liveLat = typeof live.gpsLat === 'number' ? live.gpsLat : null;
  const liveLng = typeof live.gpsLng === 'number' ? live.gpsLng : null;

  if (pinLat !== null && pinLng !== null && liveLat !== null && liveLng !== null) {
    locationDistanceKm = haversineDistanceKm(pinLat, pinLng, liveLat, liveLng);
  }

  const capturedAtMs = live.capturedAt ? Date.parse(live.capturedAt) : NaN;
  const isFreshCapture = !Number.isNaN(capturedAtMs) && Math.abs(Date.now() - capturedAtMs) <= 24 * 60 * 60 * 1000;

  if (live.method === 'LIVE_VIDEO' && live.videoUrl && live.videoUrl.includes('res.cloudinary.com')) {
    if (locationDistanceKm !== null && locationDistanceKm <= 0.35 && isFreshCapture) {
      score += 35;
      isLiveStrongMatch = true;
      checks.push({
        id: 'live_verification',
        label: 'Live Video & GPS Verification',
        status: 'PASS',
        detail: `Live walkthrough video verified within ${Math.round(locationDistanceKm * 1000)}m of map pin.`,
      });
    } else if (locationDistanceKm !== null && locationDistanceKm <= 1.5) {
      score += 26;
      isLiveStrongMatch = true;
      checks.push({
        id: 'live_verification',
        label: 'Live Video & GPS Verification',
        status: 'PASS',
        detail: `Live video recorded ~${locationDistanceKm.toFixed(2)} km from map pin (locality match).`,
      });
    } else if (locationDistanceKm !== null && locationDistanceKm > 1.5) {
      score += 10;
      liveMismatch = true;
      checks.push({
        id: 'live_verification',
        label: 'Live Video & GPS Verification',
        status: 'WARN',
        detail: `Live GPS is ${locationDistanceKm.toFixed(2)} km away from pinned location — flagged for review.`,
      });
      suggestions.push('Adjust your map pin to match the actual property location, or shoot the video on-site.');
    } else {
      score += 20;
      checks.push({
        id: 'live_verification',
        label: 'Live Video Walkthrough',
        status: 'WARN',
        detail: 'Live walkthrough video uploaded, GPS coordinates unavailable for distance check.',
      });
      suggestions.push('Enable GPS permission while recording to get instant Live Location Verified badge.');
    }
  } else if (live.method === 'LIVE_PHOTO' && live.photoUrl && live.photoUrl.includes('res.cloudinary.com')) {
    if (locationDistanceKm !== null && locationDistanceKm <= 0.35 && isFreshCapture) {
      score += 28;
      isLiveStrongMatch = true;
      checks.push({
        id: 'live_verification',
        label: 'Live Geo-Tagged Photo',
        status: 'PASS',
        detail: `Live camera photo verified within ${Math.round(locationDistanceKm * 1000)}m of map pin.`,
      });
    } else if (locationDistanceKm !== null && locationDistanceKm <= 1.5) {
      score += 21;
      isLiveStrongMatch = true;
      checks.push({
        id: 'live_verification',
        label: 'Live Geo-Tagged Photo',
        status: 'PASS',
        detail: `Live photo captured ~${locationDistanceKm.toFixed(2)} km from map pin.`,
      });
    } else if (locationDistanceKm !== null && locationDistanceKm > 1.5) {
      score += 8;
      liveMismatch = true;
      checks.push({
        id: 'live_verification',
        label: 'Live Geo-Tagged Photo',
        status: 'WARN',
        detail: `Camera GPS is ${locationDistanceKm.toFixed(2)} km away from map pin — admin review required.`,
      });
      suggestions.push('Capture the photo while standing at the property and match the map pin.');
    } else {
      score += 15;
      checks.push({
        id: 'live_verification',
        label: 'Live Geo-Tagged Photo',
        status: 'WARN',
        detail: 'Live camera photo added without GPS match.',
      });
    }
  } else if (live.method === 'GPS_DOC' && live.hasDoc) {
    score += 16;
    checks.push({
      id: 'live_verification',
      label: 'Ownership / Utility Bill Proof',
      status: 'WARN',
      detail: 'Private proof document submitted securely (Admin review required before Live badge).',
    });
    suggestions.push('For instant Live Location Verified badge, shoot a quick 5-sec live video at the property.');
  } else {
    checks.push({
      id: 'live_verification',
      label: 'Live Location Verification',
      status: 'WARN',
      detail: 'Not completed yet. Add a Live Video Shoot, Live Geo-Photo, or Ownership Proof.',
    });
    suggestions.push('Complete Live Video Shoot (5–15 sec) on-site to earn the verified trust badge.');
  }

  // 6. Optional Real Gemini Vision AI Inspection
  const candidateVisionUrls = [...uniqueImages];
  if (live.photoUrl) candidateVisionUrls.unshift(live.photoUrl);
  else if (live.videoUrl) {
    const poster = getVideoPosterUrl(live.videoUrl, 768);
    if (poster) candidateVisionUrls.unshift(poster);
  }

  const vision = await runGeminiVisionAnalysis(input, candidateVisionUrls);
  let engine: AiVerificationResult['engine'] = 'LOCAL_QUALITY_AND_GPS';
  let detectedFeatures: string[] = [];

  if (vision) {
    engine = 'GEMINI_VISION_AI';
    detectedFeatures = vision.detectedFeatures;

    checks.push({
      id: 'gemini_vision',
      label: 'AI Vision Scene Check',
      status:
        vision.recommendation === 'APPROVE' && vision.isRealProperty && !vision.possibleWatermarkOrStock
          ? 'PASS'
          : vision.recommendation === 'REJECT' || !vision.isRealProperty
          ? 'FAIL'
          : 'WARN',
      detail: vision.aiSummary,
    });

    if (vision.suspiciousFlags.length > 0) {
      suggestions.push(...vision.suspiciousFlags);
    }

    // Blend local score (65%) with real Vision AI quality score (35%)
    score = Math.round(score * 0.7 + (vision.imageQualityScore / 100) * 35);
    if (!vision.isRealProperty) score = Math.min(score, 25);
    if (vision.possibleWatermarkOrStock) score = Math.min(score, 55);
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  // Final status decision
  let status: AiVerificationResult['status'] = 'NEEDS_REVIEW';
  if (
    images.length === 0 ||
    (vision && (!vision.isRealProperty || vision.recommendation === 'REJECT'))
  ) {
    status = 'REJECTED';
  } else if (
    !liveMismatch &&
    score >= 75 &&
    (isLiveStrongMatch || (vision?.recommendation === 'APPROVE' && vision.isRealProperty))
  ) {
    status = 'VERIFIED';
  } else {
    status = 'NEEDS_REVIEW';
  }

  const summary =
    status === 'VERIFIED'
      ? `Verified (${score}/100) — ${
          isLiveStrongMatch
            ? `Live ${live.method === 'LIVE_VIDEO' ? 'video' : 'photo'} location matched`
            : 'Photos & details verified'
        }${engine === 'GEMINI_VISION_AI' ? ' with Smart AI check.' : ' with Quality & GPS check.'}`
      : status === 'REJECTED'
      ? `Needs replacement (${score}/100) — ${
          images.length === 0
            ? 'No photos uploaded.'
            : vision?.aiSummary || 'Photos failed authenticity/property verification.'
        }`
      : `Pending review (${score}/100) — ${
          liveMismatch
            ? 'Live GPS did not match map pin — adjust your pin or re-shoot on-site.'
            : images.length < 3
            ? `Upload at least 3 clear photos (${images.length}/3 uploaded) and re-run AI Check.`
            : live.method === 'GPS_DOC'
            ? 'Document submitted for Admin review.'
            : live.method === 'LIVE_VIDEO' || live.method === 'LIVE_PHOTO'
            ? 'Fix the highlighted items below and re-run AI Check to improve your score and continue.'
            : 'Add a live on-site video/photo shoot to unlock instant verification.'
        }`;

  return {
    status,
    score,
    engine,
    summary,
    locationDistanceKm,
    checks,
    detectedFeatures,
    suggestions: Array.from(new Set(suggestions)).slice(0, 5),
    visionAnalysis: vision,
    verifiedAt: new Date().toISOString(),
  };
}
