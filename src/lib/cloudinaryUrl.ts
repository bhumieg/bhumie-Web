/**
 * Client-safe Cloudinary URL optimizer & responsive srcSet builder.
 * Safe to import in both Client Components and Server Components.
 */

export interface CloudinaryOptimizeOptions {
  width?: number;
  quality?: 'auto' | 'auto:eco' | 'auto:good' | 'auto:best' | 'auto:low';
  crop?: 'limit' | 'fill' | 'thumb';
  enhance?: boolean;
  dpr?: boolean;
  format?: 'auto' | 'webp' | 'avif' | 'jpg';
}

const KNOWN_TRANSFORM_RE =
  /^(?:[a-z]{1,2}_[^,/]+(?:,[a-z]{1,2}_[^,/]+)*)$/;

function stripExistingDeliveryTransforms(url: string, marker: string): { prefix: string; rest: string } | null {
  const idx = url.indexOf(marker);
  if (idx === -1) return null;

  const prefix = url.slice(0, idx + marker.length);
  let rest = url.slice(idx + marker.length);

  // Strip a single delivery transform segment if it looks like Cloudinary transform flags
  // while keeping version segment (v123456/) and public_id intact.
  const firstSlash = rest.indexOf('/');
  if (firstSlash !== -1) {
    const firstSeg = rest.slice(0, firstSlash);
    if (
      !firstSeg.startsWith('v') &&
      KNOWN_TRANSFORM_RE.test(firstSeg) &&
      (firstSeg.includes('f_') || firstSeg.includes('q_') || firstSeg.includes('w_') || firstSeg.includes('e_'))
    ) {
      rest = rest.slice(firstSlash + 1);
    }
  }

  return { prefix, rest };
}

/**
 * Generates a fast, optimized Cloudinary image delivery URL.
 * Supports subtle quality enhancement (`e_improve`, `e_sharpen`) for property photos.
 */
export function getOptimizedImageUrl(
  url: string,
  width: number = 1200,
  options: Omit<CloudinaryOptimizeOptions, 'width'> = {}
): string {
  if (!url) return '';

  if (url.includes('res.cloudinary.com') && url.includes('/image/upload/')) {
    const parsed = stripExistingDeliveryTransforms(url, '/image/upload/');
    if (!parsed) return url;

    const {
      quality = 'auto:good',
      crop = 'limit',
      enhance = false,
      dpr = false,
      format = 'auto',
    } = options;

    const parts: string[] = [`f_${format}`, `q_${quality}`];
    if (enhance) {
      // Gentle, realistic real-estate photo enhancement (brighter lighting + subtle sharpness)
      parts.push('e_improve:45', 'e_sharpen:30');
    }
    if (crop === 'fill') {
      parts.push('c_fill', 'g_auto', `w_${width}`);
    } else if (crop === 'thumb') {
      parts.push('c_thumb', 'g_auto', `w_${width}`);
    } else {
      parts.push('c_limit', `w_${width}`);
    }
    if (dpr) {
      parts.push('dpr_auto');
    }

    return `${parsed.prefix}${parts.join(',')}/${parsed.rest}`;
  }

  // Unsplash fast width optimization fallback for existing sample/seed images
  if (url.includes('images.unsplash.com')) {
    try {
      const u = new URL(url);
      u.searchParams.set('auto', 'format');
      u.searchParams.set('fit', 'crop');
      u.searchParams.set('w', String(width));
      u.searchParams.set('q', options.quality === 'auto:best' ? '85' : '78');
      return u.toString();
    } catch {
      return url;
    }
  }

  return url;
}

/**
 * Generates responsive `srcSet` string for Cloudinary (and Unsplash) images
 * so mobile gets small fast files and laptops get crisp HD files.
 */
export function getResponsiveSrcSet(
  url: string,
  widths: number[] = [480, 768, 1200],
  options: Omit<CloudinaryOptimizeOptions, 'width'> = {}
): string | undefined {
  if (!url) return undefined;
  if (!url.includes('res.cloudinary.com') && !url.includes('images.unsplash.com')) {
    return undefined;
  }

  return widths
    .map((w) => `${getOptimizedImageUrl(url, w, options)} ${w}w`)
    .join(', ');
}

/**
 * Optimizes a Cloudinary video URL for fast adaptive playback across mobile Safari & desktop.
 */
export function getOptimizedVideoUrl(url: string, width: number = 720): string {
  if (!url) return '';
  if (url.includes('res.cloudinary.com') && url.includes('/video/upload/')) {
    const parsed = stripExistingDeliveryTransforms(url, '/video/upload/');
    if (!parsed) return url;
    // Force MP4 compatibility for iOS Safari + auto quality & codec limiting
    const cleanRest = parsed.rest.replace(/\.(webm|mov|avi|mkv)$/i, '.mp4');
    return `${parsed.prefix}f_mp4,q_auto:good,vc_auto,c_limit,w_${width}/${cleanRest}`;
  }
  return url;
}

/**
 * Gets a fast JPEG poster frame thumbnail directly from a Cloudinary video URL.
 */
export function getVideoPosterUrl(videoUrl: string, width: number = 720): string {
  if (!videoUrl) return '';
  if (videoUrl.includes('res.cloudinary.com') && videoUrl.includes('/video/upload/')) {
    const parsed = stripExistingDeliveryTransforms(videoUrl, '/video/upload/');
    if (!parsed) return '';
    const jpgRest = parsed.rest.replace(/\.(mp4|webm|mov|avi|mkv)$/i, '.jpg');
    return `${parsed.prefix}so_1,f_auto,q_auto,c_limit,w_${width}/${jpgRest}`;
  }
  return '';
}

export const BHUMIE_LOGO_BASE_URL =
  'https://res.cloudinary.com/xecgduel/image/upload/v1797939493/bhumielogo.jpg';

export const BHUMIE_LOGO_URL = getOptimizedImageUrl(BHUMIE_LOGO_BASE_URL, 280, {
  quality: 'auto:best',
  format: 'auto',
  crop: 'limit',
});

export const BHUMIE_LOGO_SRCSET = getResponsiveSrcSet(BHUMIE_LOGO_BASE_URL, [180, 280, 420], {
  quality: 'auto:best',
  format: 'auto',
  crop: 'limit',
});

/**
 * Computes distance in kilometers between two GPS coordinates using Haversine formula.
 */
export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371; // Earth radius in km
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(3));
}
