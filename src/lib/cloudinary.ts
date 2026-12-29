import { v2 as cloudinary } from 'cloudinary';
import {
  getOptimizedImageUrl,
  getOptimizedVideoUrl,
  getResponsiveSrcSet,
  getVideoPosterUrl,
} from './cloudinaryUrl';

function configureCloudinary() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  if (cloudName && apiKey && apiSecret) {
    cloudinary.config({
      cloud_name: cloudName,
      api_key: apiKey,
      api_secret: apiSecret,
      secure: true,
    });
    return { cloudName, apiKey, apiSecret };
  }

  // Fallback: parse CLOUDINARY_URL=cloudinary://api_key:api_secret@cloud_name
  const cloudinaryUrl = process.env.CLOUDINARY_URL;
  if (cloudinaryUrl && cloudinaryUrl.startsWith('cloudinary://')) {
    try {
      const parsed = new URL(cloudinaryUrl);
      const parsedConfig = {
        cloudName: parsed.hostname,
        apiKey: decodeURIComponent(parsed.username),
        apiSecret: decodeURIComponent(parsed.password),
      };
      cloudinary.config({
        cloud_name: parsedConfig.cloudName,
        api_key: parsedConfig.apiKey,
        api_secret: parsedConfig.apiSecret,
        secure: true,
      });
      return parsedConfig;
    } catch {
      // fall through to missing config error
    }
  }

  throw new Error(
    'Cloudinary environment variables are missing. Configure CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET (or CLOUDINARY_URL).'
  );
}

// Configure eagerly when env vars are present
try {
  configureCloudinary();
} catch {
  // Handled at upload/signing time so builds without secrets do not crash
}

export default cloudinary;
export {
  getOptimizedImageUrl,
  getOptimizedVideoUrl,
  getResponsiveSrcSet,
  getVideoPosterUrl,
};

export interface CloudinaryUploadResult {
  success: boolean;
  url: string;
  optimizedUrl: string;
  publicId: string;
  width?: number;
  height?: number;
  bytes?: number;
  format?: string;
  resourceType?: 'image' | 'video';
  duration?: number;
  error?: string;
}

export interface UploadImageOptions {
  enhance?: boolean;
  isPrivate?: boolean;
  maxWidth?: number;
}

/**
 * Uploads an image buffer or base64 data string to Cloudinary
 * with automatic WebP/AVIF delivery, EXIF stripping, and optional quality enhancement.
 */
export async function uploadImageToCloudinary(
  fileBufferOrBase64: string | Buffer,
  folder: string = 'bhumie/properties',
  options: UploadImageOptions = {}
): Promise<CloudinaryUploadResult> {
  try {
    configureCloudinary();
    const { enhance = false, isPrivate = false, maxWidth = 1600 } = options;

    const uploadOptions: Record<string, any> = {
      folder,
      resource_type: 'image',
      type: isPrivate ? 'authenticated' : 'upload',
      // Keep crisp high-quality master (strip unnecessary EXIF metadata for smaller files & privacy)
      transformation: [
        {
          quality: isPrivate ? 'auto:best' : 'auto:good',
          fetch_format: 'auto',
          crop: 'limit',
          width: maxWidth,
          flags: isPrivate ? undefined : 'strip_profile',
        },
      ],
    };

    // Strip undefined keys
    if (uploadOptions.transformation[0].flags === undefined) {
      delete uploadOptions.transformation[0].flags;
    }

    let res: any;
    if (Buffer.isBuffer(fileBufferOrBase64)) {
      res = await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(uploadOptions, (error, result) => {
          if (error) reject(error);
          else resolve(result);
        });
        stream.end(fileBufferOrBase64);
      });
    } else {
      res = await cloudinary.uploader.upload(fileBufferOrBase64, uploadOptions);
    }

    // Never apply visual enhancement to private identity/ownership documents
    const deliveryUrl = isPrivate
      ? res.public_id
      : getOptimizedImageUrl(res.secure_url, Math.min(maxWidth, 1400), {
          quality: 'auto:good',
          enhance,
          format: 'auto',
          crop: 'limit',
        });

    return {
      success: true,
      url: isPrivate ? '' : res.secure_url,
      optimizedUrl: deliveryUrl,
      publicId: res.public_id,
      width: res.width,
      height: res.height,
      bytes: res.bytes,
      format: res.format,
      resourceType: 'image',
    };
  } catch (err: any) {
    console.error('Cloudinary image upload error:', err);
    return {
      success: false,
      url: '',
      optimizedUrl: '',
      publicId: '',
      error: err.message || 'Image upload failed',
    };
  }
}

/**
 * Uploads a live walkthrough video buffer to Cloudinary with MP4/H.264 optimization.
 */
export async function uploadVideoToCloudinary(
  fileBuffer: Buffer,
  folder: string = 'bhumie/verifications'
): Promise<CloudinaryUploadResult> {
  try {
    configureCloudinary();

    const uploadOptions: Record<string, any> = {
      folder,
      resource_type: 'video',
      // Keep fast MP4 conversion ready for mobile Safari & desktop browsers
      eager: [{ format: 'mp4', quality: 'auto:good', video_codec: 'auto', crop: 'limit', width: 720 }],
      eager_async: true,
    };

    const res: any = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(uploadOptions, (error, result) => {
        if (error) reject(error);
        else resolve(result);
      });
      stream.end(fileBuffer);
    });

    const optimizedUrl = getOptimizedVideoUrl(res.secure_url, 720);

    return {
      success: true,
      url: res.secure_url,
      optimizedUrl,
      publicId: res.public_id,
      width: res.width,
      height: res.height,
      bytes: res.bytes,
      format: res.format,
      duration: res.duration,
      resourceType: 'video',
    };
  } catch (err: any) {
    console.error('Cloudinary video upload error:', err);
    return {
      success: false,
      url: '',
      optimizedUrl: '',
      publicId: '',
      error: err.message || 'Video upload failed',
    };
  }
}

/**
 * Generates a short-lived signed direct-upload signature so browsers can upload
 * live verification videos & large HD photos directly to Cloudinary (bypassing Vercel 4.5MB limit).
 */
export function createSignedUploadParams(options: {
  folder: string;
  resourceType: 'image' | 'video';
  isPrivate?: boolean;
}) {
  const { cloudName, apiKey, apiSecret } = configureCloudinary();
  const timestamp = Math.round(Date.now() / 1000);

  const paramsToSign: Record<string, string | number> = {
    timestamp,
    folder: options.folder,
  };

  if (options.isPrivate) {
    paramsToSign.type = 'authenticated';
  }

  const signature = cloudinary.utils.api_sign_request(paramsToSign, apiSecret);

  return {
    cloudName,
    apiKey,
    timestamp,
    folder: options.folder,
    resourceType: options.resourceType,
    type: options.isPrivate ? 'authenticated' : 'upload',
    signature,
    uploadUrl: `https://api.cloudinary.com/v1_1/${cloudName}/${options.resourceType}/upload`,
  };
}

/**
 * Generates a signed private URL for Admin-only viewing of authenticated ownership proof documents.
 */
export function getSignedPrivateDocumentUrl(publicIdOrUrl: string): string {
  configureCloudinary();

  // If legacy full URL was stored directly, return as-is only to authenticated admin
  if (publicIdOrUrl.startsWith('http://') || publicIdOrUrl.startsWith('https://')) {
    if (!publicIdOrUrl.includes('/authenticated/')) {
      return publicIdOrUrl;
    }
    const match = publicIdOrUrl.match(/\/authenticated\/(?:v\d+\/)?(.+)$/);
    if (!match) return publicIdOrUrl;
    const extractedId = match[1].replace(/\.[^/.]+$/, '');
    return cloudinary.url(extractedId, {
      resource_type: 'image',
      type: 'authenticated',
      sign_url: true,
      secure: true,
      expires_at: Math.round(Date.now() / 1000) + 300,
    });
  }

  return cloudinary.url(publicIdOrUrl, {
    resource_type: 'image',
    type: 'authenticated',
    sign_url: true,
    secure: true,
    expires_at: Math.round(Date.now() / 1000) + 300,
  });
}

export interface ParsedCloudinaryAsset {
  publicId: string;
  resourceType: 'image' | 'video';
  type: 'upload' | 'authenticated';
}

const SAFE_DELETABLE_PREFIXES = [
  'bhumie/properties/',
  'bhumie/verifications/',
  'bhumie/private_docs/',
  'bhumie/profiles/',
  'bhumie_profiles/',
];

const TRANSFORM_SEGMENT_RE = /^(?:[a-z]{1,3}_[^,/]+(?:,[a-z]{1,3}_[^,/]+)*)$/;

/**
 * Safely extracts Cloudinary public_id, resource_type, and delivery type from
 * raw URLs, transformed delivery URLs, or private authenticated public_ids.
 * Returns null for non-Cloudinary URLs, brand logo, or paths outside safe app folders.
 */
export function extractCloudinaryPublicId(
  urlOrId: string | null | undefined,
  hints?: { resourceType?: 'image' | 'video'; type?: 'upload' | 'authenticated' }
): ParsedCloudinaryAsset | null {
  if (!urlOrId || typeof urlOrId !== 'string') return null;
  const trimmed = urlOrId.trim();
  if (!trimmed) return null;

  // Never delete the site logo!
  if (/bhumielogo/i.test(trimmed)) return null;

  // Case 1: Stored private public_id (e.g. "bhumie/private_docs/abc123")
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
    const cleanId = trimmed.replace(/^\/+/, '');
    if (!SAFE_DELETABLE_PREFIXES.some((p) => cleanId.startsWith(p))) return null;
    return {
      publicId: cleanId,
      resourceType: hints?.resourceType || 'image',
      type: hints?.type || (cleanId.startsWith('bhumie/private_docs/') ? 'authenticated' : 'upload'),
    };
  }

  // Case 2: Full Cloudinary URL
  try {
    const parsed = new URL(trimmed);
    if (!parsed.hostname.includes('res.cloudinary.com')) return null;

    const pathMatch = parsed.pathname.match(/^\/[^/]+\/(image|video)\/(upload|authenticated)\/(.+)$/);
    if (!pathMatch) return null;

    const resourceType = pathMatch[1] as 'image' | 'video';
    const deliveryType = pathMatch[2] as 'upload' | 'authenticated';
    let rest = decodeURIComponent(pathMatch[3]);

    // Strip any leading transform segments (e.g. f_auto,q_auto:good,w_1400/)
    const segments = rest.split('/');
    while (
      segments.length > 1 &&
      !/^v\d+$/.test(segments[0]) &&
      TRANSFORM_SEGMENT_RE.test(segments[0]) &&
      (segments[0].includes('_'))
    ) {
      segments.shift();
    }

    // Strip optional version segment (e.g. v1797939493/)
    if (segments.length > 1 && /^v\d+$/.test(segments[0])) {
      segments.shift();
    }

    const joined = segments.join('/');
    // Remove file extension (.jpg, .webp, .mp4, etc.) to get exact public_id
    const publicId = joined.replace(/\.[a-zA-Z0-9]+$/, '');

    if (!publicId || /bhumielogo/i.test(publicId)) return null;
    if (!SAFE_DELETABLE_PREFIXES.some((p) => publicId.startsWith(p))) return null;

    return {
      publicId,
      resourceType: hints?.resourceType || resourceType,
      type: hints?.type || deliveryType,
    };
  } catch {
    return null;
  }
}

/**
 * Deletes a single asset from Cloudinary (and invalidates CDN cache).
 * Fails silently with a warning so DB deletions/updates are never blocked by stale CDN entries.
 */
export async function deleteFromCloudinary(
  urlOrId: string | null | undefined,
  hints?: { resourceType?: 'image' | 'video'; type?: 'upload' | 'authenticated' }
): Promise<{ status: 'deleted' | 'skipped' | 'failed'; publicId?: string; result?: string }> {
  const asset = extractCloudinaryPublicId(urlOrId, hints);
  if (!asset) {
    return { status: 'skipped' };
  }

  try {
    configureCloudinary();
    const res = await cloudinary.uploader.destroy(asset.publicId, {
      resource_type: asset.resourceType,
      type: asset.type,
      invalidate: true,
    });
    return {
      status: res?.result === 'ok' ? 'deleted' : 'skipped',
      publicId: asset.publicId,
      result: res?.result,
    };
  } catch (err: any) {
    console.warn('Cloudinary destroy failed for', asset.publicId, err?.message || err);
    return { status: 'failed', publicId: asset.publicId };
  }
}

/**
 * Deletes multiple assets from Cloudinary in parallel, deduplicating by public_id.
 */
export async function deleteCloudinaryAssets(
  assets: Array<
    | string
    | null
    | undefined
    | { url?: string | null; resourceType?: 'image' | 'video'; type?: 'upload' | 'authenticated' }
  >
): Promise<{ deleted: number; skipped: number; failed: number }> {
  const seen = new Set<string>();
  const targets: Array<{ url: string; resourceType?: 'image' | 'video'; type?: 'upload' | 'authenticated' }> = [];

  for (const item of assets) {
    if (!item) continue;
    const url = typeof item === 'string' ? item : item.url;
    if (!url) continue;
    const hints = typeof item === 'string' ? undefined : { resourceType: item.resourceType, type: item.type };
    const parsed = extractCloudinaryPublicId(url, hints);
    if (!parsed) continue;
    const key = `${parsed.resourceType}:${parsed.type}:${parsed.publicId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    targets.push({ url, ...hints });
  }

  if (targets.length === 0) {
    return { deleted: 0, skipped: 0, failed: 0 };
  }

  const results = await Promise.allSettled(
    targets.map((t) => deleteFromCloudinary(t.url, { resourceType: t.resourceType, type: t.type }))
  );

  let deleted = 0;
  let skipped = 0;
  let failed = 0;
  for (const r of results) {
    if (r.status === 'fulfilled') {
      if (r.value.status === 'deleted') deleted++;
      else if (r.value.status === 'failed') failed++;
      else skipped++;
    } else {
      failed++;
    }
  }

  return { deleted, skipped, failed };
}

/**
 * Returns URLs present in oldUrls whose normalized Cloudinary public_id is NO LONGER in newUrls.
 * Comparing by public_id prevents accidental deletion when only transform flags (e.g. w_1200 -> w_1400) change!
 */
export function findRemovedCloudinaryUrls(oldUrls: string[], newUrls: string[]): string[] {
  const remainingPublicIds = new Set<string>();
  for (const url of newUrls) {
    const parsed = extractCloudinaryPublicId(url);
    if (parsed) {
      remainingPublicIds.add(parsed.publicId);
    }
  }

  const removed: string[] = [];
  for (const url of oldUrls) {
    const parsed = extractCloudinaryPublicId(url);
    if (parsed && !remainingPublicIds.has(parsed.publicId)) {
      removed.push(url);
    }
  }
  return removed;
}
