/**
 * Client-side image compression, resizing & real pixel-level quality analysis.
 * Balances improved visual crispness (up to 1920px, q=0.88) while keeping payloads
 * fast and well below serverless limits (automatic step-down if > 2.4MB).
 */

export interface ImageQualityMetrics {
  width: number;
  height: number;
  aspectRatio: number;
  brightness: number; // 0 (dark) to 255 (bright)
  sharpness: number; // Laplacian variance heuristic (higher = sharper)
  contrast: number; // Stddev of luminance
  fileSizeKb: number;
  qualityScore: number; // 0 - 100
  qualityLabel: 'Excellent' | 'Good' | 'Fair' | 'Low';
  issues: string[];
  contentHash: string;
}

const TARGET_MAX_BYTES = 2.4 * 1024 * 1024; // 2.4MB safe margin under 4.5MB serverless limit

function computeQuickHash(data: Uint8ClampedArray): string {
  // Fast deterministic 64-bit-like sample fingerprint across pixels for duplicate detection
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  const step = Math.max(4, Math.floor(data.length / 4096) * 4);
  for (let i = 0; i < data.length; i += step) {
    const ch = (data[i] + data[i + 1] * 3 + data[i + 2] * 7) & 0xff;
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

function measureCanvasQuality(canvas: HTMLCanvasElement): Omit<ImageQualityMetrics, 'fileSizeKb' | 'width' | 'height' | 'aspectRatio'> {
  // Downscale to analysis size (~160px wide) for ultra-fast (<5ms) measurement
  const sampleW = Math.min(160, canvas.width);
  const sampleH = Math.max(1, Math.round((canvas.height * sampleW) / canvas.width));
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = sampleW;
  sampleCanvas.height = sampleH;
  const sCtx = sampleCanvas.getContext('2d');

  if (!sCtx) {
    return {
      brightness: 128,
      sharpness: 50,
      contrast: 45,
      qualityScore: 70,
      qualityLabel: 'Good',
      issues: [],
      contentHash: String(Date.now()),
    };
  }

  sCtx.drawImage(canvas, 0, 0, sampleW, sampleH);
  const imgData = sCtx.getImageData(0, 0, sampleW, sampleH).data;

  const gray = new Float32Array(sampleW * sampleH);
  let sum = 0;
  for (let i = 0; i < sampleW * sampleH; i++) {
    const r = imgData[i * 4];
    const g = imgData[i * 4 + 1];
    const b = imgData[i * 4 + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    gray[i] = lum;
    sum += lum;
  }

  const brightness = sum / gray.length;

  let varSum = 0;
  for (let i = 0; i < gray.length; i++) {
    const diff = gray[i] - brightness;
    varSum += diff * diff;
  }
  const contrast = Math.sqrt(varSum / gray.length);

  // Laplacian variance for sharpness / blur detection
  let lapSum = 0;
  let lapSqSum = 0;
  let lapCount = 0;
  for (let y = 1; y < sampleH - 1; y++) {
    for (let x = 1; x < sampleW - 1; x++) {
      const idx = y * sampleW + x;
      const lap =
        gray[idx - 1] +
        gray[idx + 1] +
        gray[idx - sampleW] +
        gray[idx + sampleW] -
        4 * gray[idx];
      lapSum += lap;
      lapSqSum += lap * lap;
      lapCount++;
    }
  }
  const lapMean = lapCount > 0 ? lapSum / lapCount : 0;
  const sharpness = lapCount > 0 ? lapSqSum / lapCount - lapMean * lapMean : 0;

  const issues: string[] = [];
  let score = 100;

  if (canvas.width < 600 || canvas.height < 400) {
    score -= 25;
    issues.push('Low resolution photo (use HD 800px+ for better reach)');
  } else if (canvas.width < 900) {
    score -= 8;
  }

  if (brightness < 50) {
    score -= 22;
    issues.push('Photo looks too dark — try brighter lighting');
  } else if (brightness < 70) {
    score -= 10;
    issues.push('Slightly dim lighting (Cloudinary will auto-brighten)');
  } else if (brightness > 225) {
    score -= 18;
    issues.push('Photo looks overexposed / washed out');
  }

  if (contrast < 22) {
    score -= 15;
    issues.push('Low contrast / hazy photo');
  }

  if (sharpness < 80) {
    score -= 25;
    issues.push('Photo appears blurry — retake with steady hand');
  } else if (sharpness < 180) {
    score -= 10;
    issues.push('Slightly soft focus');
  }

  const finalScore = Math.max(10, Math.min(100, Math.round(score)));
  const qualityLabel: ImageQualityMetrics['qualityLabel'] =
    finalScore >= 82 ? 'Excellent' : finalScore >= 65 ? 'Good' : finalScore >= 45 ? 'Fair' : 'Low';

  return {
    brightness: Math.round(brightness),
    sharpness: Math.round(sharpness),
    contrast: Math.round(contrast),
    qualityScore: finalScore,
    qualityLabel,
    issues,
    contentHash: computeQuickHash(imgData),
  };
}

function canvasToFile(
  canvas: HTMLCanvasElement,
  originalName: string,
  quality: number
): Promise<File | null> {
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) return resolve(null);
        const safeName = originalName.replace(/\.[^/.]+$/, '') || 'property';
        resolve(
          new File([blob], `${safeName}.jpg`, {
            type: 'image/jpeg',
            lastModified: Date.now(),
          })
        );
      },
      'image/jpeg',
      quality
    );
  });
}

/**
 * Compresses & analyzes an image in one pass.
 * Returns both the optimized File and real quality metrics for AI verification.
 */
export async function compressAndAnalyzeImage(
  file: File,
  maxWidth: number = 1920,
  maxHeight: number = 1920,
  quality: number = 0.88
): Promise<{ file: File; metrics: ImageQualityMetrics | null }> {
  if (typeof window === 'undefined' || !window.FileReader || !window.HTMLCanvasElement) {
    return { file, metrics: null };
  }

  return new Promise((resolve) => {
    const reader = new FileReader();

    reader.onload = (e) => {
      const img = new Image();

      img.onload = async () => {
        try {
          const origW = img.naturalWidth || img.width;
          const origH = img.naturalHeight || img.height;

          let width = origW;
          let height = origH;

          if (width > maxWidth || height > maxHeight) {
            if (width > height) {
              height = Math.round((height * maxWidth) / width);
              width = maxWidth;
            } else {
              width = Math.round((width * maxHeight) / height);
              height = maxHeight;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            return resolve({ file, metrics: null });
          }

          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, width, height);

          const rawMetrics = measureCanvasQuality(canvas);

          // If original is already compact JPEG/WebP under 400KB and within bounds, keep it crisp
          let outputFile: File | null = file;
          if (file.size > 400 * 1024 || width < origW || height < origH || /heic|heif/i.test(file.type || file.name)) {
            outputFile = await canvasToFile(canvas, file.name, quality);

            // Auto step-down if still larger than serverless payload margin
            if (outputFile && outputFile.size > TARGET_MAX_BYTES) {
              outputFile = await canvasToFile(canvas, file.name, 0.78);
            }
            if (outputFile && outputFile.size > TARGET_MAX_BYTES) {
              const smallerCanvas = document.createElement('canvas');
              const ratio = 1400 / Math.max(width, height);
              smallerCanvas.width = Math.round(width * ratio);
              smallerCanvas.height = Math.round(height * ratio);
              const sCtx = smallerCanvas.getContext('2d');
              if (sCtx) {
                sCtx.imageSmoothingEnabled = true;
                sCtx.imageSmoothingQuality = 'high';
                sCtx.drawImage(canvas, 0, 0, smallerCanvas.width, smallerCanvas.height);
                outputFile = await canvasToFile(smallerCanvas, file.name, 0.76);
              }
            }
          }

          const finalFile = outputFile || file;
          const metrics: ImageQualityMetrics = {
            width,
            height,
            aspectRatio: Number((width / Math.max(1, height)).toFixed(2)),
            fileSizeKb: Math.round(finalFile.size / 1024),
            ...rawMetrics,
          };

          resolve({ file: finalFile, metrics });
        } catch {
          resolve({ file, metrics: null });
        }
      };

      img.onerror = () => resolve({ file, metrics: null });
      img.src = e.target?.result as string;
    };

    reader.onerror = () => resolve({ file, metrics: null });
    reader.readAsDataURL(file);
  });
}

/**
 * Backward-compatible wrapper returning just the compressed File.
 */
export async function compressAndResizeImage(
  file: File,
  maxWidth: number = 1920,
  maxHeight: number = 1920,
  quality: number = 0.88
): Promise<File> {
  const { file: compressed } = await compressAndAnalyzeImage(file, maxWidth, maxHeight, quality);
  return compressed;
}
