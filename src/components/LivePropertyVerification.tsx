'use client';

import React, { useState, useRef, useEffect } from 'react';
import {
  Video,
  Camera,
  FileCheck2,
  MapPin,
  ShieldCheck,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Square,
  RotateCcw,
  Upload,
  Lock,
  Radio,
} from 'lucide-react';
import { getOptimizedVideoUrl, haversineDistanceKm } from '@/lib/cloudinaryUrl';
import { compressAndResizeImage } from '@/lib/imageCompression';

export interface LiveVerificationPayload {
  method: 'LIVE_VIDEO' | 'LIVE_PHOTO' | 'GPS_DOC' | 'NONE';
  videoUrl?: string | null;
  photoUrl?: string | null;
  docPublicId?: string | null;
  docName?: string | null;
  gpsLat?: number | null;
  gpsLng?: number | null;
  gpsAccuracy?: number | null;
  capturedAt?: string | null;
  watermarkText?: string | null;
  distanceKm?: number | null;
}

interface Props {
  pinLat: number;
  pinLng: number;
  locality: string;
  city: string;
  value: LiveVerificationPayload;
  onChange: (next: LiveVerificationPayload) => void;
  onRequireAuth?: () => void;
  isLoggedIn: boolean;
}

function getSupportedRecorderMimeType(): string {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9,opus',
    'video/webm',
  ];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported?.(type)) return type;
  }
  return '';
}

export default function LivePropertyVerification({
  pinLat,
  pinLng,
  locality,
  city,
  value,
  onChange,
  onRequireAuth,
  isLoggedIn,
}: Props) {
  const [activeTab, setActiveTab] = useState<'LIVE_VIDEO' | 'LIVE_PHOTO' | 'GPS_DOC'>(
    value.method === 'LIVE_PHOTO'
      ? 'LIVE_PHOTO'
      : value.method === 'GPS_DOC'
      ? 'GPS_DOC'
      : 'LIVE_VIDEO'
  );

  // Camera & Recording state
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [maxSeconds] = useState(15);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);

  // Live GPS state
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'fetching' | 'ready' | 'error'>('idle');
  const [liveGps, setLiveGps] = useState<{
    lat: number;
    lng: number;
    accuracy: number;
    distanceKm: number;
  } | null>(
    value.gpsLat && value.gpsLng
      ? {
          lat: value.gpsLat,
          lng: value.gpsLng,
          accuracy: value.gpsAccuracy || 0,
          distanceKm: haversineDistanceKm(pinLat, pinLng, value.gpsLat, value.gpsLng),
        }
      : null
  );

  const stopCamera = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setRecording(false);
  };

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  const fetchLiveGps = (): Promise<{
    lat: number;
    lng: number;
    accuracy: number;
    distanceKm: number;
  } | null> => {
    return new Promise((resolve) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        setGpsStatus('error');
        resolve(null);
        return;
      }
      setGpsStatus('fetching');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          const accuracy = Math.round(pos.coords.accuracy || 0);
          const distanceKm = haversineDistanceKm(pinLat, pinLng, lat, lng);
          const data = { lat, lng, accuracy, distanceKm };
          setLiveGps(data);
          setGpsStatus('ready');
          resolve(data);
        },
        () => {
          setGpsStatus('error');
          resolve(null);
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
      );
    });
  };

  const buildWatermark = (gps: { lat: number; lng: number; accuracy: number; distanceKm: number } | null) => {
    const ts = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
    if (gps) {
      return `BHUMIE LIVE • ${gps.lat.toFixed(5)}, ${gps.lng.toFixed(5)} (±${gps.accuracy}m) • ${Math.round(
        gps.distanceKm * 1000
      )}m from pin • ${ts} IST`;
    }
    return `BHUMIE LIVE • ${locality}, ${city} • ${ts} IST`;
  };

  const startLiveCamera = async (withAudio: boolean) => {
    if (!isLoggedIn) {
      onRequireAuth?.();
      return;
    }

    setErrorMsg(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('Live camera is not supported on this browser. Please use HTTPS on Chrome or Safari, or try Ownership Proof.');
      return;
    }

    // Fetch live GPS in parallel while requesting camera permission
    fetchLiveGps();

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: withAudio,
        });
      } catch {
        // Fallback without audio if microphone denied
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
      }

      streamRef.current = stream;
      setCameraActive(true);

      // Attach stream once video element mounts
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch (err: any) {
      setErrorMsg(
        err?.name === 'NotAllowedError'
          ? 'Camera permission denied. Please allow camera access in browser settings or use the Ownership Proof tab.'
          : 'Could not open camera. Please close other camera apps and try again.'
      );
    }
  };

  // Capture a stamped JPEG snapshot from the live video stream
  const captureStampedFrame = (watermarkText: string): Promise<File | null> => {
    return new Promise((resolve) => {
      const video = videoRef.current;
      if (!video || !video.videoWidth) return resolve(null);

      const canvas = document.createElement('canvas');
      const maxW = 1280;
      const scale = Math.min(1, maxW / video.videoWidth);
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve(null);

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      // Burn clean verification watermark bar at bottom
      const barH = Math.max(44, Math.round(canvas.height * 0.085));
      ctx.fillStyle = 'rgba(10, 20, 40, 0.72)';
      ctx.fillRect(0, canvas.height - barH, canvas.width, barH);
      ctx.fillStyle = '#34d399';
      ctx.beginPath();
      ctx.arc(20, canvas.height - barH / 2, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${Math.max(12, Math.round(canvas.width * 0.018))}px system-ui, sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.fillText(watermarkText, 36, canvas.height - barH / 2, canvas.width - 48);

      canvas.toBlob(
        (blob) => {
          if (!blob) return resolve(null);
          resolve(
            new File([blob], `bhumie-live-${Date.now()}.jpg`, {
              type: 'image/jpeg',
              lastModified: Date.now(),
            })
          );
        },
        'image/jpeg',
        0.88
      );
    });
  };

  // Upload media directly to Cloudinary using a signed short-lived token (bypasses Vercel 4.5MB limit!)
  const uploadDirectToCloudinary = (
    file: File | Blob,
    resourceType: 'image' | 'video',
    isPrivate: boolean = false
  ): Promise<{ secureUrl: string; publicId: string }> => {
    return new Promise(async (resolve, reject) => {
      try {
        const sigRes = await fetch('/api/upload/signature', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ resourceType, isPrivate }),
        });

        const sigText = await sigRes.text();
        let sigData: any;
        try {
          sigData = JSON.parse(sigText);
        } catch {
          return reject(new Error(`Upload signing error (${sigRes.status}).`));
        }

        if (!sigRes.ok || !sigData.success) {
          return reject(new Error(sigData.message || 'Could not authorize direct upload.'));
        }

        const fd = new FormData();
        fd.append('file', file);
        fd.append('api_key', sigData.apiKey);
        fd.append('timestamp', String(sigData.timestamp));
        fd.append('signature', sigData.signature);
        fd.append('folder', sigData.folder);
        if (isPrivate) {
          fd.append('type', 'authenticated');
        }

        const xhr = new XMLHttpRequest();
        xhr.open('POST', sigData.uploadUrl, true);
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable) {
            setUploadPercent(Math.round((ev.loaded / ev.total) * 100));
          }
        };
        xhr.onload = () => {
          try {
            const resp = JSON.parse(xhr.responseText);
            if (xhr.status >= 200 && xhr.status < 300 && resp.secure_url) {
              resolve({ secureUrl: resp.secure_url, publicId: resp.public_id });
            } else {
              reject(new Error(resp.error?.message || `Upload failed (${xhr.status}). Please try again.`));
            }
          } catch {
            reject(new Error('Unexpected response while uploading. Please try again.'));
          }
        };
        xhr.onerror = () => reject(new Error('Network error while uploading. Please check your connection.'));
        xhr.send(fd);
      } catch (err: any) {
        reject(err);
      }
    });
  };

  // Start Live Video Walkthrough Shoot
  const handleStartRecording = async () => {
    if (!streamRef.current) return;
    setErrorMsg(null);
    chunksRef.current = [];
    setRecordSeconds(0);

    const mimeType = getSupportedRecorderMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = mimeType
        ? new MediaRecorder(streamRef.current, {
            mimeType,
            videoBitsPerSecond: 1200000, // crisp 1.2 Mbps compact live video
          })
        : new MediaRecorder(streamRef.current);
    } catch {
      setErrorMsg('Video recording is not supported on this browser. Please switch to Live Geo-Photo tab.');
      return;
    }

    // Grab latest GPS & keyframe snapshot right as walkthrough starts
    const gpsPromise = liveGps ? Promise.resolve(liveGps) : fetchLiveGps();
    const initialWatermark = buildWatermark(liveGps);
    const snapshotPromise = captureStampedFrame(initialWatermark);

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunksRef.current.push(ev.data);
      }
    };

    recorder.onstop = async () => {
      setRecording(false);
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }

      const finalType = mimeType || 'video/webm';
      const blob = new Blob(chunksRef.current, { type: finalType });
      if (blob.size < 10000) {
        setErrorMsg('Video was too short. Please record at least 3 seconds.');
        return;
      }

      setUploading(true);
      setUploadPercent(0);
      setStatusMsg('Uploading live walkthrough video...');

      try {
        const gps = await gpsPromise;
        const watermarkText = buildWatermark(gps);
        const snapshotFile = await snapshotPromise;

        const videoResult = await uploadDirectToCloudinary(blob, 'video', false);
        const optimizedVideoUrl = getOptimizedVideoUrl(videoResult.secureUrl, 720);

        let photoUrl: string | null = null;
        if (snapshotFile) {
          setStatusMsg('Saving geo-stamped verification frame...');
          try {
            const snapUpload = await uploadDirectToCloudinary(snapshotFile, 'image', false);
            photoUrl = snapUpload.secureUrl;
          } catch {
            // Optional poster frame failure shouldn't fail the whole video verification
          }
        }

        onChange({
          method: 'LIVE_VIDEO',
          videoUrl: optimizedVideoUrl,
          photoUrl,
          gpsLat: gps?.lat ?? null,
          gpsLng: gps?.lng ?? null,
          gpsAccuracy: gps?.accuracy ?? null,
          distanceKm: gps?.distanceKm ?? null,
          capturedAt: new Date().toISOString(),
          watermarkText,
        });

        stopCamera();
        setStatusMsg('');
      } catch (err: any) {
        setErrorMsg(err.message || 'Failed to upload live verification video.');
      } finally {
        setUploading(false);
        setUploadPercent(0);
      }
    };

    recorderRef.current = recorder;
    recorder.start(500);
    setRecording(true);

    timerRef.current = setInterval(() => {
      setRecordSeconds((prev) => {
        if (prev + 1 >= maxSeconds) {
          handleStopRecording();
          return maxSeconds;
        }
        return prev + 1;
      });
    }, 1000);
  };

  const handleStopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  // Capture Live Geo-Tagged Camera Photo
  const handleCaptureLivePhoto = async () => {
    if (!videoRef.current) return;
    setErrorMsg(null);
    setUploading(true);
    setUploadPercent(10);
    setStatusMsg('Capturing live geo-tagged camera photo...');

    try {
      const gps = liveGps || (await fetchLiveGps());
      const watermarkText = buildWatermark(gps);
      const photoFile = await captureStampedFrame(watermarkText);
      if (!photoFile) throw new Error('Failed to capture camera frame.');

      setStatusMsg('Uploading verified live photo...');
      const uploaded = await uploadDirectToCloudinary(photoFile, 'image', false);

      onChange({
        method: 'LIVE_PHOTO',
        photoUrl: uploaded.secureUrl,
        gpsLat: gps?.lat ?? null,
        gpsLng: gps?.lng ?? null,
        gpsAccuracy: gps?.accuracy ?? null,
        distanceKm: gps?.distanceKm ?? null,
        capturedAt: new Date().toISOString(),
        watermarkText,
      });

      stopCamera();
      setStatusMsg('');
    } catch (err: any) {
      setErrorMsg(err.message || 'Live photo capture failed.');
    } finally {
      setUploading(false);
      setUploadPercent(0);
    }
  };

  // Upload Private Ownership / Utility Bill Proof (Other Option)
  const handleProofDocUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!isLoggedIn) {
      onRequireAuth?.();
      e.target.value = '';
      return;
    }

    setErrorMsg(null);
    setUploading(true);
    setStatusMsg('Uploading proof document privately (encrypted & admin-only)...');

    try {
      const gps = await fetchLiveGps();
      const compressed = await compressAndResizeImage(file, 1800, 1800, 0.9);
      const uploaded = await uploadDirectToCloudinary(compressed, 'image', true);

      onChange({
        method: 'GPS_DOC',
        docPublicId: uploaded.publicId,
        docName: file.name,
        gpsLat: gps?.lat ?? null,
        gpsLng: gps?.lng ?? null,
        gpsAccuracy: gps?.accuracy ?? null,
        distanceKm: gps?.distanceKm ?? null,
        capturedAt: new Date().toISOString(),
        watermarkText: buildWatermark(gps),
      });
      setStatusMsg('');
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not upload proof document.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const resetVerification = () => {
    stopCamera();
    // Best-effort cleanup of unsaved verification media (server guards against deleting saved refs)
    if (value.videoUrl) {
      fetch('/api/upload/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: value.videoUrl, resourceType: 'video' }),
      }).catch(() => {});
    }
    if (value.photoUrl) {
      fetch('/api/upload/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: value.photoUrl, resourceType: 'image' }),
      }).catch(() => {});
    }
    if (value.docPublicId) {
      fetch('/api/upload/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ publicId: value.docPublicId, resourceType: 'image', isPrivate: true }),
      }).catch(() => {});
    }
    onChange({ method: 'NONE' });
  };

  const distanceMeters =
    value.distanceKm !== undefined && value.distanceKm !== null
      ? Math.round(value.distanceKm * 1000)
      : liveGps
      ? Math.round(liveGps.distanceKm * 1000)
      : null;
  const isGpsMatched = distanceMeters !== null && distanceMeters <= 1500;

  return (
    <div className="space-y-5">
      {/* Method Selector Tabs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => {
            stopCamera();
            setActiveTab('LIVE_VIDEO');
          }}
          className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
            activeTab === 'LIVE_VIDEO'
              ? 'bg-emerald-50 border-emerald-500 ring-2 ring-emerald-500/20'
              : 'bg-gray-50 border-gray-200 hover:bg-gray-100'
          }`}
        >
          <div className="flex items-center justify-between mb-1">
            <Video className={`w-5 h-5 ${activeTab === 'LIVE_VIDEO' ? 'text-emerald-600' : 'text-gray-500'}`} />
            <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-600 text-white">
              Best
            </span>
          </div>
          <div className="text-xs font-black text-gray-900">Live Video Shoot</div>
          <div className="text-[11px] text-gray-500">5–15 sec on-site walkthrough + GPS</div>
        </button>

        <button
          type="button"
          onClick={() => {
            stopCamera();
            setActiveTab('LIVE_PHOTO');
          }}
          className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
            activeTab === 'LIVE_PHOTO'
              ? 'bg-blue-50 border-blue-500 ring-2 ring-blue-500/20'
              : 'bg-gray-50 border-gray-200 hover:bg-gray-100'
          }`}
        >
          <Camera className={`w-5 h-5 mb-1 ${activeTab === 'LIVE_PHOTO' ? 'text-blue-600' : 'text-gray-500'}`} />
          <div className="text-xs font-black text-gray-900">Live Geo-Photo</div>
          <div className="text-[11px] text-gray-500">Instant camera click + GPS stamp</div>
        </button>

        <button
          type="button"
          onClick={() => {
            stopCamera();
            setActiveTab('GPS_DOC');
          }}
          className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
            activeTab === 'GPS_DOC'
              ? 'bg-indigo-50 border-indigo-500 ring-2 ring-indigo-500/20'
              : 'bg-gray-50 border-gray-200 hover:bg-gray-100'
          }`}
        >
          <FileCheck2 className={`w-5 h-5 mb-1 ${activeTab === 'GPS_DOC' ? 'text-indigo-600' : 'text-gray-500'}`} />
          <div className="text-xs font-black text-gray-900">Ownership Proof</div>
          <div className="text-[11px] text-gray-500">Electricity bill / deed (Admin only)</div>
        </button>
      </div>

      {/* Live GPS Match Status Bar */}
      <div className="p-3.5 rounded-2xl bg-gray-50 border border-gray-200 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <MapPin className={`w-4 h-4 shrink-0 ${isGpsMatched ? 'text-emerald-600' : 'text-blue-600'}`} />
          <div>
            {gpsStatus === 'fetching' ? (
              <span className="font-semibold text-blue-700">Fetching high-accuracy live GPS...</span>
            ) : liveGps ? (
              <span className="font-semibold text-gray-800">
                Live GPS ready •{' '}
                <strong className={liveGps.distanceKm <= 0.35 ? 'text-emerald-600' : liveGps.distanceKm <= 1.5 ? 'text-amber-600' : 'text-red-600'}>
                  {liveGps.distanceKm < 1
                    ? `${Math.round(liveGps.distanceKm * 1000)}m`
                    : `${liveGps.distanceKm.toFixed(2)} km`}{' '}
                  from map pin
                </strong>{' '}
                <span className="text-gray-400">(±{liveGps.accuracy}m)</span>
              </span>
            ) : (
              <span className="text-gray-600">
                Pinned location: {locality}, {city} ({pinLat.toFixed(4)}, {pinLng.toFixed(4)})
              </span>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={fetchLiveGps}
          className="px-3 py-1 rounded-lg bg-white border border-gray-200 hover:bg-gray-100 text-[11px] font-bold text-gray-700 cursor-pointer"
        >
          Refresh GPS
        </button>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Completed Verification Preview */}
      {value.method !== 'NONE' && (value.videoUrl || value.photoUrl || value.docPublicId) && (
        <div className="p-4 rounded-2xl bg-emerald-50/80 border border-emerald-200 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-emerald-800">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <div>
                <div className="text-xs font-black">
                  {value.method === 'LIVE_VIDEO'
                    ? 'Live Video Walkthrough Captured!'
                    : value.method === 'LIVE_PHOTO'
                    ? 'Live Geo-Tagged Photo Captured!'
                    : 'Private Ownership Proof Attached!'}
                </div>
                {value.watermarkText && (
                  <div className="text-[10px] text-emerald-700 font-mono truncate max-w-md">
                    {value.watermarkText}
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={resetVerification}
              className="px-3 py-1.5 rounded-xl bg-white border border-emerald-200 text-xs font-bold text-gray-700 hover:bg-gray-50 flex items-center gap-1 cursor-pointer shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Retake
            </button>
          </div>

          {value.method === 'LIVE_VIDEO' && value.videoUrl && (
            <video
              src={value.videoUrl}
              poster={value.photoUrl || undefined}
              controls
              playsInline
              className="w-full max-h-64 rounded-xl bg-black object-contain"
            />
          )}

          {value.method === 'LIVE_PHOTO' && value.photoUrl && (
            <img
              src={value.photoUrl}
              alt="Live verified capture"
              className="w-full max-h-64 rounded-xl object-cover border border-emerald-200"
            />
          )}

          {value.method === 'GPS_DOC' && (
            <div className="flex items-center gap-2 text-xs text-indigo-800 bg-white/90 rounded-xl p-3 border border-indigo-100">
              <Lock className="w-4 h-4 text-indigo-600 shrink-0" />
              <span>
                <strong>{value.docName || 'Verification document'}</strong> uploaded privately. Never visible publicly — only authorized Bhumie Admin can verify it.
              </span>
            </div>
          )}
        </div>
      )}

      {/* Active Capture Area */}
      {value.method === 'NONE' && (activeTab === 'LIVE_VIDEO' || activeTab === 'LIVE_PHOTO') && (
        <div className="rounded-3xl border-2 border-dashed border-gray-200 bg-gray-950/5 overflow-hidden">
          {!cameraActive && !uploading ? (
            <div className="p-8 text-center space-y-3">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-600/10 text-emerald-600 flex items-center justify-center">
                {activeTab === 'LIVE_VIDEO' ? (
                  <Video className="w-7 h-7" />
                ) : (
                  <Camera className="w-7 h-7" />
                )}
              </div>
              <h4 className="text-sm font-black text-gray-900">
                {activeTab === 'LIVE_VIDEO'
                  ? 'Start Live Property Video Shoot (5–15 sec)'
                  : 'Open Live Camera for Geo-Tagged Photo'}
              </h4>
              <p className="text-xs text-gray-500 max-w-md mx-auto">
                {activeTab === 'LIVE_VIDEO'
                  ? 'Walk from the entrance into the rooms/workspace so AI & buyers confirm it is real and located at your map pin. Gallery uploads are blocked for authenticity.'
                  : 'Click a real-time photo directly from your camera with live GPS & timestamp watermark.'}
              </p>
              <button
                type="button"
                onClick={() => startLiveCamera(activeTab === 'LIVE_VIDEO')}
                className="px-5 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md shadow-emerald-600/20 inline-flex items-center gap-2 cursor-pointer"
              >
                {activeTab === 'LIVE_VIDEO' ? <Video className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
                <span>Open Live Camera</span>
              </button>
            </div>
          ) : uploading ? (
            <div className="p-10 text-center space-y-3 bg-white">
              <Loader2 className="w-8 h-8 text-emerald-600 animate-spin mx-auto" />
              <div className="text-xs font-bold text-gray-900">{statusMsg || 'Uploading...'}</div>
              {uploadPercent > 0 && (
                <div className="max-w-xs mx-auto">
                  <div className="h-2 rounded-full bg-gray-200 overflow-hidden">
                    <div
                      className="h-full bg-emerald-600 transition-all duration-200"
                      style={{ width: `${uploadPercent}%` }}
                    />
                  </div>
                  <div className="text-[11px] font-bold text-emerald-700 mt-1">{uploadPercent}%</div>
                </div>
              )}
            </div>
          ) : (
            <div className="relative bg-black">
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className="w-full max-h-80 object-cover"
              />

              {/* Live HUD Watermark Overlay */}
              <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none">
                <span className="px-2.5 py-1 rounded-full bg-black/65 backdrop-blur-sm text-white text-[10px] font-black flex items-center gap-1.5">
                  <Radio className={`w-3 h-3 ${recording ? 'text-red-500 animate-pulse' : 'text-emerald-400'}`} />
                  {recording ? `REC • 00:${String(recordSeconds).padStart(2, '0')} / 00:${maxSeconds}` : 'LIVE CAMERA READY'}
                </span>
                {liveGps && (
                  <span className="px-2.5 py-1 rounded-full bg-black/65 backdrop-blur-sm text-emerald-300 text-[10px] font-mono font-bold">
                    {liveGps.distanceKm < 1
                      ? `${Math.round(liveGps.distanceKm * 1000)}m pin match`
                      : `${liveGps.distanceKm.toFixed(1)} km`}
                  </span>
                )}
              </div>

              {/* Camera Controls */}
              <div className="p-4 bg-gray-950 flex items-center justify-center gap-3">
                {activeTab === 'LIVE_VIDEO' ? (
                  !recording ? (
                    <button
                      type="button"
                      onClick={handleStartRecording}
                      className="px-5 py-2.5 rounded-full bg-red-600 hover:bg-red-700 text-white text-xs font-bold flex items-center gap-2 cursor-pointer shadow-lg"
                    >
                      <span className="w-2.5 h-2.5 rounded-full bg-white" />
                      Start Recording ({maxSeconds}s max)
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleStopRecording}
                      className="px-5 py-2.5 rounded-full bg-white text-red-600 text-xs font-black flex items-center gap-2 cursor-pointer shadow-lg"
                    >
                      <Square className="w-3.5 h-3.5 fill-red-600" />
                      Stop & Verify Video ({recordSeconds}s)
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    onClick={handleCaptureLivePhoto}
                    className="px-5 py-2.5 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-2 cursor-pointer shadow-lg"
                  >
                    <Camera className="w-4 h-4" />
                    Capture Geo-Tagged Photo
                  </button>
                )}

                <button
                  type="button"
                  onClick={stopCamera}
                  className="px-4 py-2.5 rounded-full bg-gray-800 hover:bg-gray-700 text-gray-200 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Other Option: Private Ownership / Utility Bill Proof */}
      {value.method === 'NONE' && activeTab === 'GPS_DOC' && (
        <div className="relative rounded-3xl border-2 border-dashed border-indigo-200 bg-indigo-50/40 p-7 text-center">
          <input
            type="file"
            accept="image/*"
            disabled={uploading}
            onChange={handleProofDocUpload}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed z-10"
          />
          {uploading ? (
            <div className="space-y-2">
              <Loader2 className="w-7 h-7 text-indigo-600 animate-spin mx-auto" />
              <div className="text-xs font-bold text-indigo-800">{statusMsg || 'Uploading securely...'}</div>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-indigo-600/10 text-indigo-600 flex items-center justify-center">
                <Upload className="w-6 h-6" />
              </div>
              <h4 className="text-sm font-black text-gray-900">
                Upload Electricity Bill, Property Tax Receipt, or Deed
              </h4>
              <p className="text-xs text-gray-500 max-w-md mx-auto">
                Can&apos;t visit the property right now? Upload a clear proof photo. It is stored privately and securely, and is only visible to Bhumie verification reviewers.
              </p>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-indigo-200 text-[11px] font-bold text-indigo-700">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Private & Encrypted • Never Shown Publicly</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
