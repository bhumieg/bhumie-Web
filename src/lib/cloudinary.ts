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
