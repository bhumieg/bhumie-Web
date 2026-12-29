import { NextRequest, NextResponse } from 'next/server';
import { uploadImageToCloudinary, uploadVideoToCloudinary } from '@/lib/cloudinary';
import { getAuthUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const ALLOWED_FOLDERS = new Set([
  'bhumie/properties',
  'bhumie/verifications',
  'bhumie/private_docs',
  'bhumie_profiles',
  'bhumie/profiles',
]);

function sanitizeFolder(folder: string | null | undefined, fallback: string): string {
  if (!folder) return fallback;
  return ALLOWED_FOLDERS.has(folder) ? folder : fallback;
}

export async function POST(req: NextRequest) {
  try {
    const contentType = req.headers.get('content-type') || '';

    // Case 1: Multipart FormData (Direct File Upload from browser)
    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const files = formData.getAll('files') as File[];
      const singleFile = formData.get('file') as File | null;
      const uploadType = ((formData.get('type') as string) || 'property').toLowerCase();
      const rawFolder = formData.get('folder') as string | null;

      const isPrivateDoc = uploadType === 'document';
      const isVideo = uploadType === 'video';
      const isProperty = uploadType === 'property' || rawFolder === 'bhumie/properties';
      const enhanceParam = formData.get('enhance');
      const shouldEnhance = !isPrivateDoc && (enhanceParam === 'true' || (enhanceParam !== 'false' && isProperty));

      // Require auth for private docs and verification videos
      if (isPrivateDoc || isVideo) {
        const user = await getAuthUser(req);
        if (!user) {
          return NextResponse.json(
            { success: false, message: 'Authentication required for verification uploads.' },
            { status: 401 }
          );
        }
      }

      const defaultFolder = isPrivateDoc
        ? 'bhumie/private_docs'
        : isVideo
        ? 'bhumie/verifications'
        : 'bhumie/properties';
      const targetFolder = sanitizeFolder(rawFolder, defaultFolder);

      const uploadFiles: File[] = [];
      if (files && files.length > 0) {
        uploadFiles.push(...files);
      } else if (singleFile) {
        uploadFiles.push(singleFile);
      }

      if (uploadFiles.length === 0) {
        return NextResponse.json(
          { success: false, message: 'No files provided.' },
          { status: 400 }
        );
      }

      // Video upload branch (small videos < 4MB; large videos use /api/upload/signature direct upload)
      if (isVideo) {
        const videoFile = uploadFiles[0];
        const buffer = Buffer.from(await videoFile.arrayBuffer());
        const result = await uploadVideoToCloudinary(buffer, targetFolder);
        if (!result.success) {
          return NextResponse.json(
            { success: false, message: result.error || 'Video upload failed' },
            { status: 500 }
          );
        }
        return NextResponse.json({
          success: true,
          url: result.optimizedUrl || result.url,
          rawUrl: result.url,
          publicId: result.publicId,
          duration: result.duration,
          resourceType: 'video',
          message: 'Live walkthrough video uploaded & optimized.',
        });
      }

      const uploadedItems: Array<{
        url: string;
        publicId: string;
        width?: number;
        height?: number;
        bytes?: number;
        format?: string;
      }> = [];
      const errors: string[] = [];

      for (const file of uploadFiles) {
        const isImage =
          !file.type ||
          file.type.startsWith('image/') ||
          /\.(jpg|jpeg|png|webp|heic|heif|gif|bmp|tiff)$/i.test(file.name);

        if (!isImage) {
          errors.push(`Unsupported file format: ${file.name}`);
          continue;
        }

        try {
          const arrayBuffer = await file.arrayBuffer();
          const buffer = Buffer.from(arrayBuffer);

          const uploadResult = await uploadImageToCloudinary(buffer, targetFolder, {
            enhance: shouldEnhance,
            isPrivate: isPrivateDoc,
            maxWidth: isProperty ? 1600 : isPrivateDoc ? 1800 : 800,
          });

          if (uploadResult.success) {
            uploadedItems.push({
              url: isPrivateDoc ? uploadResult.publicId : uploadResult.optimizedUrl || uploadResult.url,
              publicId: uploadResult.publicId,
              width: uploadResult.width,
              height: uploadResult.height,
              bytes: uploadResult.bytes,
              format: uploadResult.format,
            });
          } else {
            errors.push(uploadResult.error || 'Upload error');
          }
        } catch (err: any) {
          errors.push(err.message || 'File processing error');
        }
      }

      if (uploadedItems.length === 0) {
        return NextResponse.json(
          {
            success: false,
            message: errors.join(', ') || 'Failed to upload image(s). Please try again.',
          },
          { status: 500 }
        );
      }

      return NextResponse.json({
        success: true,
        url: uploadedItems[0].url,
        urls: uploadedItems.map((i) => i.url),
        publicId: uploadedItems[0].publicId,
        assets: uploadedItems,
        enhanced: shouldEnhance,
        isPrivate: isPrivateDoc,
        message: `${uploadedItems.length} file(s) uploaded & optimized successfully.`,
      });
    }

    // Case 2: JSON Payload (Base64 data URI or remote image URL)
    const body = await req.json();
    const {
      image,
      url,
      folder = 'bhumie/properties',
      enhance = true,
      isPrivate = false,
    } = body;

    if (isPrivate) {
      const user = await getAuthUser(req);
      if (!user) {
        return NextResponse.json(
          { success: false, message: 'Authentication required.' },
          { status: 401 }
        );
      }
    }

    const source = image || url;
    if (!source) {
      return NextResponse.json(
        { success: false, message: 'Missing image data (base64 or image url).' },
        { status: 400 }
      );
    }

    const targetFolder = sanitizeFolder(folder, isPrivate ? 'bhumie/private_docs' : 'bhumie/properties');
    const uploadResult = await uploadImageToCloudinary(source, targetFolder, {
      enhance: !isPrivate && Boolean(enhance),
      isPrivate: Boolean(isPrivate),
      maxWidth: 1600,
    });

    if (!uploadResult.success) {
      return NextResponse.json(
        { success: false, message: uploadResult.error || 'File upload failed. Please try again.' },
        { status: 500 }
      );
    }

    const returnedUrl = isPrivate ? uploadResult.publicId : uploadResult.optimizedUrl || uploadResult.url;
    return NextResponse.json({
      success: true,
      url: returnedUrl,
      urls: [returnedUrl],
      originalUrl: isPrivate ? undefined : uploadResult.url,
      publicId: uploadResult.publicId,
      width: uploadResult.width,
      height: uploadResult.height,
      bytes: uploadResult.bytes,
      enhanced: !isPrivate && Boolean(enhance),
    });
  } catch (error: any) {
    console.error('API /upload error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Internal server error during upload.' },
      { status: 500 }
    );
  }
}
