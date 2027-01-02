'use client';

import React, { useState, useEffect, use } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import {
  ArrowLeft,
  Heart,
  Share2,
  CheckCircle2,
  MapPin,
  Bed,
  Bath,
  Maximize2,
  Layers,
  Sofa,
  Phone,
  MessageCircle,
  Shield,
  Wifi,
  Car,
  ChevronLeft,
  ChevronRight,
  Send,
  Loader2,
  Clock,
  Sparkles,
  ShieldCheck,
  Video,
  Camera,
  Check,
  AlertTriangle,
  Briefcase,
  Handshake,
  Calendar,
  IdCard,
} from 'lucide-react';
import ConnectionStepper from '@/components/ConnectionStepper';
import {
  getOptimizedImageUrl,
  getResponsiveSrcSet,
  getOptimizedVideoUrl,
  getVideoPosterUrl,
} from '@/lib/cloudinaryUrl';

export default function PropertyDetailsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const router = useRouter();
  const { id } = use(params);
  const { user, openAuthModal } = useAuth();

  const [property, setProperty] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [isFavorite, setIsFavorite] = useState(false);
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [inquiryName, setInquiryName] = useState('');
  const [inquiryPhone, setInquiryPhone] = useState('');
  const [inquiryEmail, setInquiryEmail] = useState('');
  const [inquiryMessage, setInquiryMessage] = useState('');
  const [inquirySuccess, setInquirySuccess] = useState(false);
  const [submittingInquiry, setSubmittingInquiry] = useState(false);
  const [startingChat, setStartingChat] = useState(false);

  // 5-Step Buyer-Seller Connection Tracking & Schedule Visit Modal
  const [myConnection, setMyConnection] = useState<any>(null);
  const [ownerIncomingCount, setOwnerIncomingCount] = useState(0);
  const [visitModalOpen, setVisitModalOpen] = useState(false);
  const [visitDate, setVisitDate] = useState('');
  const [visitTimeSlot, setVisitTimeSlot] = useState('Morning (10 AM - 12 PM)');
  const [visitNote, setVisitNote] = useState('');
  const [requestBooking, setRequestBooking] = useState(true);
  const [submittingVisit, setSubmittingVisit] = useState(false);

  useEffect(() => {
    fetchProperty();
  }, [id]);

  useEffect(() => {
    if (!user || !id) return;
    fetch(`/api/connections?propertyId=${encodeURIComponent(id)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.success) {
          setMyConnection(d.connection || null);
          setOwnerIncomingCount(d.incomingCount || 0);
        }
      })
      .catch(() => {});
  }, [user, id]);

  const openBookingModal = (asBooking = true) => {
    if (!user) {
      openAuthModal();
      return;
    }
    setRequestBooking(asBooking);
    setVisitModalOpen(true);
  };

  const handleScheduleVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      openAuthModal();
      return;
    }
    setSubmittingVisit(true);
    try {
      const res = await fetch('/api/connections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          propertyId: id,
          visitDate: visitDate || undefined,
          visitTimeSlot,
          buyerNote: visitNote,
          requestBooking,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setMyConnection(data.connection);
        setVisitModalOpen(false);
        alert(data.message || (requestBooking ? 'Booking request sent!' : 'Visit request sent!'));
      } else {
        alert(data.message || 'Could not submit request.');
      }
    } catch {
      alert('Network error submitting request.');
    } finally {
      setSubmittingVisit(false);
    }
  };

  const handleStartChat = async () => {
    if (!user) {
      openAuthModal();
      return;
    }

    if (property?.ownerId === user.id) {
      alert('This is your own property listing! Opening your Messages inbox...');
      router.push('/chat');
      return;
    }

    try {
      setStartingChat(true);
      const res = await fetch('/api/chat/get-or-create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ propertyId: property.id }),
      });
      const data = await res.json();
      if (data.success && data.conversationId) {
        router.push(`/chat?id=${data.conversationId}`);
      } else {
        alert(data.message || 'Unable to open chat');
      }
    } catch {
      alert('Network error connecting to chat');
    } finally {
      setStartingChat(false);
    }
  };

  const fetchProperty = async () => {
    try {
      setLoading(true);
      const res = await fetch(`/api/properties/${id}`);
      const data = await res.json();
      if (data.success && data.property) {
        setProperty(data.property);
        if (user) {
          setInquiryName(user.name || '');
          setInquiryEmail(user.email || '');
          setInquiryPhone(user.phone || '');
        }
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const toggleFavorite = async () => {
    if (!user) {
      openAuthModal();
      return;
    }
    try {
      const res = await fetch(`/api/properties/${id}/favorite`, { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        setIsFavorite(data.isFavorite);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleShare = () => {
    if (navigator.share) {
      navigator.share({
        title: property.title,
        text: `Check out this property on Bhumie: ${property.title} for ${property.priceDisplay}`,
        url: window.location.href,
      });
    } else {
      navigator.clipboard.writeText(window.location.href);
      alert('Link copied to clipboard!');
    }
  };

  const handleInquirySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingInquiry(true);
    try {
      const res = await fetch(`/api/properties/${id}/inquire`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: inquiryName,
          phone: inquiryPhone,
          email: inquiryEmail,
          message: inquiryMessage,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setInquirySuccess(true);
      } else {
        alert(data.message || 'Failed to submit inquiry');
      }
    } catch (err) {
      alert('Network error submitting inquiry');
    } finally {
      setSubmittingInquiry(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-blue-600 animate-spin" />
      </div>
    );
  }

  if (!property) {
    return (
      <div className="min-h-screen py-20 text-center max-w-md mx-auto px-4">
        <h2 className="text-xl font-bold text-gray-900 mb-2">Property Not Found</h2>
        <p className="text-xs text-gray-500 mb-6">This property might have been removed or rented out.</p>
        <Link href="/properties" className="px-4 py-2 bg-blue-600 text-white rounded-xl text-xs font-bold">
          Explore Other Properties
        </Link>
      </div>
    );
  }

  const images = property.images && property.images.length > 0 ? property.images : [
    'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1200&q=80',
  ];
  const activeRawImg = images[activeImageIndex];
  const activeOptImg = getOptimizedImageUrl(activeRawImg, 1280, {
    quality: 'auto:good',
    enhance: activeRawImg.includes('res.cloudinary.com'),
  });
  const activeSrcSet = getResponsiveSrcSet(activeRawImg, [640, 960, 1400], {
    quality: 'auto:good',
    enhance: activeRawImg.includes('res.cloudinary.com'),
  });
  const isWorkspace =
    property.listingCategory === 'WORKSPACE' ||
    property.listingCategory === 'COMMERCIAL' ||
    ['Office', 'Shop', 'Workspace', 'Co-working'].includes(property.propertyType);
  const aiData = property.aiVerificationData as any;
  const liveVideoSrc = property.liveVideoUrl ? getOptimizedVideoUrl(property.liveVideoUrl, 720) : '';
  const liveVideoPoster = property.livePhotoUrl
    ? getOptimizedImageUrl(property.livePhotoUrl, 720)
    : property.liveVideoUrl
    ? getVideoPosterUrl(property.liveVideoUrl, 720)
    : '';

  const isUnavailable = property.status === 'SOLD' || property.status === 'RENTED';
  const isOwnerViewing = Boolean(user && property.ownerId === user.id);

  return (
    <div className="min-h-screen pb-28 pt-4 sm:pt-8 px-4 sm:px-6 lg:px-8 max-w-5xl mx-auto">
      {/* Unavailable Banner when Sold / Rented */}
      {isUnavailable && (
        <div className="mb-4 p-4 rounded-2xl bg-gray-900 text-white flex flex-wrap items-center justify-between gap-3 shadow-md">
          <div className="flex items-center gap-2.5 text-xs sm:text-sm font-bold">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
            <span>
              This property is currently marked <strong>{property.status}</strong> and is unavailable for new requests.
            </span>
          </div>
          {isOwnerViewing && (
            <Link
              href="/my-properties"
              className="px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold"
            >
              Re-list as Available
            </Link>
          )}
        </div>
      )}

      {/* Top Bar with Back, Share, Favorite */}
      <div className="flex items-center justify-between mb-4">
        <button
          onClick={() => router.back()}
          className="flex items-center gap-1.5 text-xs font-bold text-gray-600 hover:text-gray-900 bg-white px-3 py-2 rounded-xl border border-gray-200 cursor-pointer shadow-xs"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>

        <div className="flex items-center gap-2">
          <button
            onClick={handleShare}
            className="p-2 bg-white rounded-xl border border-gray-200 text-gray-600 hover:text-gray-900 cursor-pointer shadow-xs"
            title="Share"
          >
            <Share2 className="w-4 h-4" />
          </button>
          <button
            onClick={toggleFavorite}
            className="p-2 bg-white rounded-xl border border-gray-200 text-gray-600 hover:text-red-500 cursor-pointer shadow-xs"
            title="Save"
          >
            <Heart className={`w-4 h-4 ${isFavorite ? 'fill-red-500 text-red-500' : ''}`} />
          </button>
        </div>
      </div>

      {/* Image Gallery / Carousel */}
      <div className="relative rounded-3xl overflow-hidden aspect-[16/9] sm:aspect-[21/9] bg-gray-900 shadow-md mb-8">
        <img
          src={activeOptImg}
          srcSet={activeSrcSet}
          sizes="(max-width: 768px) 100vw, 1024px"
          fetchPriority="high"
          decoding="async"
          alt={property.title}
          className="w-full h-full object-cover"
        />

        {/* Counter Badge (e.g. 1/12) */}
        <div className="absolute top-4 right-4 px-3 py-1 bg-black/60 backdrop-blur-md rounded-full text-white text-xs font-bold">
          {activeImageIndex + 1}/{images.length}
        </div>

        {/* Arrows if multiple images */}
        {images.length > 1 && (
          <>
            <button
              onClick={() => setActiveImageIndex((prev) => (prev === 0 ? images.length - 1 : prev - 1))}
              className="absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/80 hover:bg-white flex items-center justify-center text-gray-800 backdrop-blur-sm cursor-pointer shadow-md"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              onClick={() => setActiveImageIndex((prev) => (prev === images.length - 1 ? 0 : prev + 1))}
              className="absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/80 hover:bg-white flex items-center justify-center text-gray-800 backdrop-blur-sm cursor-pointer shadow-md"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </>
        )}
      </div>

      {/* Title & Verified Badge */}
      <div className="bg-white rounded-3xl p-6 sm:p-8 border border-gray-100 shadow-xs mb-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <span
                className={`px-2.5 py-0.5 rounded-lg text-xs font-black uppercase tracking-wider inline-flex items-center gap-1 ${
                  isWorkspace
                    ? 'bg-indigo-600 text-white'
                    : 'bg-blue-50 text-blue-700'
                }`}
              >
                {isWorkspace && <Briefcase className="w-3 h-3" />}
                {isWorkspace ? 'Workspace / Office' : property.purpose === 'RENT' ? 'For Rent' : 'For Sale'}
              </span>
              {property.liveVerified && (
                <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-emerald-600 text-white text-xs font-bold">
                  {property.liveVerificationMethod === 'LIVE_VIDEO' ? (
                    <Video className="w-3.5 h-3.5" />
                  ) : (
                    <Camera className="w-3.5 h-3.5" />
                  )}
                  Live Location Verified
                </span>
              )}
              {(property.aiVerificationStatus === 'VERIFIED' || property.verified) && (
                <span className="flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-blue-600 text-white text-xs font-bold">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {property.aiVerificationStatus === 'VERIFIED'
                    ? `AI Verified (${property.aiVerificationScore ?? 85}/100)`
                    : 'Verified'}
                </span>
              )}
            </div>

            <h1 className="text-2xl sm:text-3xl font-black text-gray-900 tracking-tight">
              {property.title}
            </h1>

            <p className="flex items-center gap-1 text-xs sm:text-sm text-gray-500 mt-1.5">
              <MapPin className="w-4 h-4 text-gray-400 shrink-0" />
              <span>{property.locality}, {property.city}, {property.state || 'Delhi-NCR'}</span>
            </p>
          </div>

          {/* Pricing Box */}
          <div className="md:text-right">
            <div className="text-3xl font-black text-blue-600 tracking-tight">
              {property.priceDisplay}
            </div>
            {property.securityDeposit && (
              <p className="text-xs text-gray-500 font-semibold mt-0.5">
                Security Deposit ₹{property.securityDeposit.toLocaleString('en-IN')}
              </p>
            )}
            {property.maintenance && (
              <p className="text-xs text-gray-400">
                Maintenance: ₹{property.maintenance.toLocaleString('en-IN')}/mo
              </p>
            )}
          </div>
        </div>

        {/* Quick Specs Pills */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 pt-6 border-t border-gray-100">
          <div className="bg-gray-50 rounded-2xl p-3.5 text-center border border-gray-100">
            <Bed className="w-5 h-5 text-blue-600 mx-auto mb-1" />
            <div className="text-xs text-gray-400 font-medium">Bedrooms</div>
            <div className="text-sm font-black text-gray-900">{property.bedrooms} Beds</div>
          </div>

          <div className="bg-gray-50 rounded-2xl p-3.5 text-center border border-gray-100">
            <Bath className="w-5 h-5 text-blue-600 mx-auto mb-1" />
            <div className="text-xs text-gray-400 font-medium">Bathrooms</div>
            <div className="text-sm font-black text-gray-900">{property.bathrooms} Baths</div>
          </div>

          <div className="bg-gray-50 rounded-2xl p-3.5 text-center border border-gray-100">
            <Maximize2 className="w-5 h-5 text-blue-600 mx-auto mb-1" />
            <div className="text-xs text-gray-400 font-medium">Carpet Area</div>
            <div className="text-sm font-black text-gray-900">{property.carpetArea || '1050'} Sq.ft</div>
          </div>

          <div className="bg-gray-50 rounded-2xl p-3.5 text-center border border-gray-100">
            <Layers className="w-5 h-5 text-blue-600 mx-auto mb-1" />
            <div className="text-xs text-gray-400 font-medium">Floor Level</div>
            <div className="text-sm font-black text-gray-900">
              {property.floor || '2nd Floor'}
              {property.totalFloors ? ` / ${property.totalFloors}` : ''}
            </div>
          </div>

          <div className="bg-gray-50 rounded-2xl p-3.5 text-center border border-gray-100">
            <Sparkles className="w-5 h-5 text-blue-600 mx-auto mb-1" />
            <div className="text-xs text-gray-400 font-medium">Balconies</div>
            <div className="text-sm font-black text-gray-900">
              {property.balconies !== null && property.balconies !== undefined
                ? `${property.balconies} Balcony`
                : '1 Balcony'}
            </div>
          </div>

          <div className="bg-gray-50 rounded-2xl p-3.5 text-center border border-gray-100">
            <Sofa className="w-5 h-5 text-blue-600 mx-auto mb-1" />
            <div className="text-xs text-gray-400 font-medium">Furnishing</div>
            <div className="text-sm font-black text-gray-900">{property.furnishing}</div>
          </div>
        </div>
      </div>

      {/* Property Details Section */}
      <div className="bg-white rounded-3xl p-6 sm:p-8 border border-gray-100 shadow-xs mb-6">
        <h3 className="text-lg font-black text-gray-900 mb-4">Property Specifications & Details</h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
          <div>
            <span className="text-gray-400 block font-medium">Property Type</span>
            <span className="text-sm font-bold text-gray-900">{property.propertyType}</span>
          </div>
          <div>
            <span className="text-gray-400 block font-medium">Available From</span>
            <span className="text-sm font-bold text-gray-900">{property.availableFrom || 'Immediate'}</span>
          </div>
          <div>
            <span className="text-gray-400 block font-medium">Age of Property</span>
            <span className="text-sm font-bold text-gray-900">{property.ageOfProperty || '2-5 Years'}</span>
          </div>
          <div>
            <span className="text-gray-400 block font-medium">BHK Type</span>
            <span className="text-sm font-bold text-gray-900">{property.bhk}</span>
          </div>
          <div>
            <span className="text-gray-400 block font-medium">Floor Details</span>
            <span className="text-sm font-bold text-gray-900">
              {property.floor || '2nd'} {property.totalFloors ? `(Total ${property.totalFloors} Floors)` : ''}
            </span>
          </div>
          <div>
            <span className="text-gray-400 block font-medium">Lift / Elevator</span>
            <span className="text-sm font-bold text-gray-900">
              {property.hasLift ? '✓ Lift Available' : 'No Lift'}
            </span>
          </div>
          <div>
            <span className="text-gray-400 block font-medium">Road Width</span>
            <span className="text-sm font-bold text-gray-900">
              {property.roadWidth ? property.roadWidth : 'Standard Colony Road'}
            </span>
          </div>
          <div>
            <span className="text-gray-400 block font-medium">Balcony Count</span>
            <span className="text-sm font-bold text-gray-900">
              {property.balconies !== null && property.balconies !== undefined
                ? `${property.balconies} Balconies`
                : '1 Balcony'}
            </span>
          </div>
        </div>

        {/* Description */}
        <div className="mt-6 pt-6 border-t border-gray-100">
          <h4 className="text-sm font-black text-gray-900 mb-2">Description</h4>
          <p className="text-xs sm:text-sm text-gray-600 leading-relaxed whitespace-pre-line">
            {property.description}
          </p>
        </div>
      </div>

      {/* Amenities Section */}
      {property.amenities && property.amenities.length > 0 && (
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-gray-100 shadow-xs mb-6">
          <h3 className="text-lg font-black text-gray-900 mb-4">Amenities Available</h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            {property.amenities.map((amenity: string) => (
              <div
                key={amenity}
                className="flex items-center gap-2.5 p-3 rounded-2xl bg-gray-50 border border-gray-100 text-xs font-bold text-gray-800"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>{amenity}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* AI Verification & Live Walkthrough Proof Section */}
      {(property.aiVerificationStatus || property.liveVideoUrl || property.livePhotoUrl) && (
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-gray-100 shadow-xs mb-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-black text-gray-900 flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-600" />
                AI &amp; Live Location Verification
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                {property.aiVerificationSummary || 'Automated quality, authenticity, and live GPS location check.'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`px-3 py-1 rounded-full text-xs font-black ${
                  property.aiVerificationStatus === 'VERIFIED'
                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                    : property.aiVerificationStatus === 'REJECTED'
                    ? 'bg-red-100 text-red-700 border border-red-200'
                    : 'bg-amber-50 text-amber-800 border border-amber-200'
                }`}
              >
                {property.aiVerificationStatus || 'PENDING'}
                {typeof property.aiVerificationScore === 'number' ? ` • ${property.aiVerificationScore}/100` : ''}
              </span>
            </div>
          </div>

          {typeof property.aiVerificationScore === 'number' && (
            <div className="h-2.5 rounded-full bg-gray-100 overflow-hidden">
              <div
                className={`h-full transition-all ${
                  property.aiVerificationScore >= 75
                    ? 'bg-emerald-500'
                    : property.aiVerificationScore >= 50
                    ? 'bg-amber-500'
                    : 'bg-red-500'
                }`}
                style={{ width: `${Math.max(5, Math.min(100, property.aiVerificationScore))}%` }}
              />
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Live Video Walkthrough or Geo Photo Player */}
            {(liveVideoSrc || property.livePhotoUrl) && (
              <div className="space-y-2">
                <div className="text-xs font-black text-gray-700 uppercase flex items-center gap-1.5">
                  {liveVideoSrc ? <Video className="w-4 h-4 text-emerald-600" /> : <Camera className="w-4 h-4 text-blue-600" />}
                  <span>
                    {liveVideoSrc ? 'Owner Live Walkthrough Video' : 'Live Geo-Tagged Camera Photo'}
                  </span>
                </div>
                {liveVideoSrc ? (
                  <video
                    src={liveVideoSrc}
                    poster={liveVideoPoster || undefined}
                    controls
                    playsInline
                    preload="metadata"
                    className="w-full max-h-64 rounded-2xl bg-black object-contain border border-gray-200"
                  />
                ) : (
                  <img
                    src={getOptimizedImageUrl(property.livePhotoUrl, 720)}
                    alt="Live geo-tagged property photo"
                    loading="lazy"
                    className="w-full max-h-64 rounded-2xl object-cover border border-gray-200"
                  />
                )}
                {property.liveLocationDistanceKm !== null && property.liveLocationDistanceKm !== undefined && (
                  <p className="text-[11px] font-bold text-emerald-700">
                    ✓ Shot within{' '}
                    {property.liveLocationDistanceKm < 1
                      ? `${Math.round(property.liveLocationDistanceKm * 1000)}m`
                      : `${Number(property.liveLocationDistanceKm).toFixed(2)} km`}{' '}
                    of pinned property address
                  </p>
                )}
              </div>
            )}

            {/* Structured Verification Checks */}
            {Array.isArray(aiData?.checks) && aiData.checks.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-black text-gray-700 uppercase">Verification Checks</div>
                <div className="space-y-2">
                  {aiData.checks.map((chk: any) => (
                    <div
                      key={chk.id}
                      className="flex items-start gap-2.5 p-2.5 rounded-xl bg-gray-50 border border-gray-100 text-xs"
                    >
                      {chk.status === 'PASS' ? (
                        <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : chk.status === 'FAIL' ? (
                        <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      ) : (
                        <Clock className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <div className="font-bold text-gray-900">{chk.label}</div>
                        <div className="text-[11px] text-gray-500">{chk.detail}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 5-Step Connection Tracking & Schedule Visit Card */}
      <div className="bg-white rounded-3xl p-6 sm:p-8 border border-gray-100 shadow-xs mb-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-black text-gray-900 flex items-center gap-2">
              <Handshake className="w-5 h-5 text-blue-600" />
              Connection &amp; Visit Tracker
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Easy 5-step process — view, connect/visit, get Lead ID, negotiate, and dual-confirm deal closure.
            </p>
          </div>
          {myConnection?.leadId && (
            <span className="px-3 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-black font-mono inline-flex items-center gap-1.5">
              <IdCard className="w-3.5 h-3.5" /> {myConnection.leadId}
            </span>
          )}
        </div>

        <ConnectionStepper
          stage={myConnection?.stage || null}
          dealOutcome={myConnection?.dealOutcome || null}
          leadId={myConnection?.leadId || null}
        />

        <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-gray-100">
          {myConnection?.bookingStatus === 'BOOKED' && (
            <div className="w-full p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-emerald-900">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <div className="text-xs">
                  <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white font-black mr-2">
                    BOOKED
                  </span>
                  <span className="font-bold">Confirmed by Owner</span>
                  {myConnection.bookingReference && (
                    <span className="ml-2 font-mono font-black text-emerald-800">
                      Ref: {myConnection.bookingReference}
                    </span>
                  )}
                </div>
              </div>
              <Link
                href="/deals?tab=buyer"
                className="text-xs font-bold text-emerald-700 hover:underline"
              >
                View Booking →
              </Link>
            </div>
          )}

          {myConnection?.bookingStatus === 'PENDING' && (
            <div className="w-full p-3.5 rounded-2xl bg-amber-50 border border-amber-200 flex items-center gap-2 text-xs text-amber-900 font-bold">
              <Clock className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                Booking Request Sent — Pending Owner Confirmation. You will receive a notification once confirmed.
              </span>
            </div>
          )}

          {myConnection?.bookingStatus === 'DECLINED' && (
            <div className="w-full p-3.5 rounded-2xl bg-red-50 border border-red-200 flex items-center gap-2 text-xs text-red-800 font-semibold">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
              <span>Booking request was declined by the owner. You can chat or send a new booking request.</span>
            </div>
          )}

          {isOwnerViewing ? (
            <>
              <span className="text-xs text-gray-600 font-semibold">
                You own this property • <strong>{ownerIncomingCount}</strong> buyer connection(s) received
              </span>
              <div className="flex items-center gap-2">
                <Link
                  href="/deals?tab=seller"
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                >
                  Manage Bookings &amp; Leads →
                </Link>
                <Link
                  href={`/properties/${property.id}/edit`}
                  className="px-4 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold"
                >
                  Edit Property
                </Link>
              </div>
            </>
          ) : myConnection ? (
            <>
              <span className="text-xs font-semibold text-blue-800">
                Current Stage: <strong>{myConnection.stage}</strong>
                {myConnection.visitDate ? ` • Visit: ${myConnection.visitDate}` : ''}
                {myConnection.bookingStatus && myConnection.bookingStatus !== 'NONE'
                  ? ` • Booking: ${myConnection.bookingStatus}`
                  : ''}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {!isUnavailable &&
                  myConnection.bookingStatus !== 'PENDING' &&
                  myConnection.bookingStatus !== 'BOOKED' && (
                    <button
                      type="button"
                      onClick={() => openBookingModal(true)}
                      className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Send Request for Booking</span>
                    </button>
                  )}
                <Link
                  href="/deals?tab=buyer"
                  className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
                >
                  Open My Deals &amp; Confirm →
                </Link>
              </div>
            </>
          ) : isUnavailable ? (
            <span className="text-xs font-bold text-gray-500">
              Property is currently {property.status} — new booking &amp; visit requests are paused.
            </span>
          ) : (
            <>
              <span className="text-xs text-gray-500">
                Ready to book or visit? Send a request directly to the property owner.
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => openBookingModal(true)}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Send Request for Booking</span>
                </button>
                <button
                  type="button"
                  onClick={() => openBookingModal(false)}
                  className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <Calendar className="w-4 h-4" />
                  <span>Schedule Visit</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Owner Contact Card */}
      <div className="bg-white rounded-3xl p-6 sm:p-8 border border-gray-100 shadow-xs mb-8 flex flex-col sm:flex-row items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          {property.owner?.avatar ? (
            <img
              src={property.owner.avatar}
              alt={property.ownerName || 'Owner'}
              className="w-14 h-14 rounded-2xl object-cover border-2 border-blue-100 shadow-md"
            />
          ) : (
            <div className="w-14 h-14 rounded-2xl bg-blue-600 text-white font-black text-xl flex items-center justify-center shadow-md shadow-blue-500/20">
              {property.ownerName ? property.ownerName[0] : 'O'}
            </div>
          )}
          <div>
            <div className="flex items-center gap-2">
              <h4 className="font-black text-gray-900 text-base">{property.ownerName || 'Property Owner'}</h4>
              {(property.owner?.sellerVerified || property.owner?.verificationStatus === 'VERIFIED') ? (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 flex items-center gap-1 border border-emerald-200">
                  <Shield className="w-3 h-3 text-emerald-600" />
                  Verified Seller (PAN & Aadhaar)
                </span>
              ) : (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-blue-50 text-blue-700">
                  Direct Owner Listing
                </span>
              )}
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              Direct Owner Listing • Zero Brokerage & Instant Contact
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
          {!isUnavailable && !isOwnerViewing && (
            <button
              onClick={() => {
                if (myConnection?.bookingStatus === 'BOOKED' || myConnection?.bookingStatus === 'PENDING') {
                  router.push('/deals?tab=buyer');
                  return;
                }
                openBookingModal(true);
              }}
              className="flex-1 sm:flex-none px-5 py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-md shadow-emerald-500/25 transition-all cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {myConnection?.bookingStatus === 'BOOKED'
                  ? 'BOOKED • View Status'
                  : myConnection?.bookingStatus === 'PENDING'
                  ? 'Booking Pending'
                  : 'Send Request for Booking'}
              </span>
            </button>
          )}
          <button
            onClick={handleStartChat}
            disabled={startingChat}
            className="flex-1 sm:flex-none px-6 py-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-md shadow-blue-500/25 transition-all cursor-pointer disabled:opacity-50"
          >
            {startingChat ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <MessageCircle className="w-4 h-4" />
            )}
            <span>Chat with Owner</span>
          </button>
          <a
            href={`tel:${property.ownerPhone || '+919876543210'}`}
            className="flex-1 sm:flex-none px-5 py-3.5 rounded-xl border border-gray-200 hover:bg-gray-50 text-gray-800 text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            <Phone className="w-4 h-4" />
            <span>Call</span>
          </a>
        </div>
      </div>

      {/* Floating Bottom Action Bar */}
      <div className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-gray-100 p-3 sm:hidden">
        <div className="flex items-center gap-2 max-w-md mx-auto">
          {!isUnavailable && !isOwnerViewing && (
            <button
              onClick={() => {
                if (myConnection?.bookingStatus === 'BOOKED' || myConnection?.bookingStatus === 'PENDING') {
                  router.push('/deals?tab=buyer');
                  return;
                }
                openBookingModal(true);
              }}
              className="flex-1 py-3 rounded-2xl bg-emerald-600 text-white font-bold text-[11px] flex items-center justify-center gap-1 shadow-md cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>
                {myConnection?.bookingStatus === 'BOOKED'
                  ? 'BOOKED'
                  : myConnection?.bookingStatus === 'PENDING'
                  ? 'Pending'
                  : 'Book Now'}
              </span>
            </button>
          )}
          <button
            onClick={handleStartChat}
            disabled={startingChat}
            className="flex-1 py-3 rounded-2xl bg-blue-600 text-white font-bold text-[11px] flex items-center justify-center gap-1.5 shadow-lg shadow-blue-500/25 cursor-pointer disabled:opacity-50"
          >
            {startingChat ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <MessageCircle className="w-3.5 h-3.5" />
            )}
            <span>Chat</span>
          </button>
          <a
            href={`tel:${property.ownerPhone || '+919876543210'}`}
            className="flex-1 py-3 rounded-2xl border-2 border-blue-600 text-blue-600 font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Phone className="w-3.5 h-3.5" />
            <span>Call</span>
          </a>
        </div>
      </div>

      {/* Booking Request / Schedule Visit Modal */}
      {visitModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="relative w-full max-w-md bg-white rounded-3xl shadow-2xl p-6 sm:p-7 border border-gray-100">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
              <div>
                <h3 className="text-lg font-black text-gray-900">
                  {requestBooking ? 'Send Request for Booking' : 'Connect / Schedule Visit'}
                </h3>
                <p className="text-xs text-gray-500 truncate max-w-xs">{property.title}</p>
              </div>
              <button
                onClick={() => setVisitModalOpen(false)}
                className="text-gray-400 hover:text-gray-700 p-1 text-sm font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleScheduleVisit} className="space-y-4">
              <label className="flex items-start gap-2.5 p-3 rounded-2xl bg-emerald-50 border border-emerald-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requestBooking}
                  onChange={(e) => setRequestBooking(e.target.checked)}
                  className="mt-0.5 accent-emerald-600 w-4 h-4 rounded"
                />
                <span className="text-xs text-emerald-900 leading-snug">
                  <strong className="block">Send Booking Request for Owner Confirmation</strong>
                  Owner will receive your request immediately and confirm it to update your status to{' '}
                  <strong>BOOKED</strong>.
                </span>
              </label>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                  Preferred Visit / Move-in Date {requestBooking ? '(Optional)' : ''}
                </label>
                <input
                  type="date"
                  required={!requestBooking}
                  value={visitDate}
                  onChange={(e) => setVisitDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-xs font-semibold text-gray-800"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                  Preferred Time Slot
                </label>
                <select
                  value={visitTimeSlot}
                  onChange={(e) => setVisitTimeSlot(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-xs font-semibold bg-white text-gray-800"
                >
                  <option value="Morning (10 AM - 12 PM)">Morning (10 AM - 12 PM)</option>
                  <option value="Afternoon (12 PM - 4 PM)">Afternoon (12 PM - 4 PM)</option>
                  <option value="Evening (4 PM - 7 PM)">Evening (4 PM - 7 PM)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                  Note for Owner (Optional)
                </label>
                <textarea
                  rows={3}
                  value={visitNote}
                  onChange={(e) => setVisitNote(e.target.value)}
                  placeholder="Share move-in date, family/team size, or questions..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-xs text-gray-800"
                />
              </div>

              <button
                type="submit"
                disabled={submittingVisit}
                className={`w-full py-3.5 text-white text-xs font-bold rounded-xl flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 ${
                  requestBooking
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                {submittingVisit ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : requestBooking ? (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Send Request for Booking</span>
                  </>
                ) : (
                  <>
                    <Calendar className="w-4 h-4" />
                    <span>Send Connect &amp; Visit Request</span>
                  </>
                )}
              </button>
              <p className="text-[11px] text-gray-500 text-center">
                Track booking confirmation and notifications in <strong>My Visits &amp; Deals</strong>.
              </p>
            </form>
          </div>
        </div>
      )}

      {/* Inquiry / Chat Modal */}
      {contactModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="relative w-full max-w-md bg-white rounded-3xl shadow-2xl p-6 sm:p-8 border border-gray-100">
            <div className="flex items-center justify-between pb-4 border-b border-gray-100 mb-4">
              <div>
                <h3 className="text-lg font-black text-gray-900">Contact Owner</h3>
                <p className="text-xs text-gray-500 truncate">{property.title}</p>
              </div>
              <button
                onClick={() => setContactModalOpen(false)}
                className="text-gray-400 hover:text-gray-700 p-1 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            {inquirySuccess ? (
              <div className="text-center py-8">
                <div className="w-12 h-12 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-3">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <h4 className="text-base font-bold text-gray-900 mb-1">Inquiry Sent Successfully!</h4>
                <p className="text-xs text-gray-500 mb-6">
                  The property owner has received your request and will contact you directly on {inquiryPhone}.
                </p>
                <button
                  onClick={() => {
                    setInquirySuccess(false);
                    setContactModalOpen(false);
                  }}
                  className="px-5 py-2.5 bg-blue-600 text-white text-xs font-bold rounded-xl"
                >
                  Done
                </button>
              </div>
            ) : (
              <form onSubmit={handleInquirySubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Your Full Name</label>
                  <input
                    type="text"
                    required
                    value={inquiryName}
                    onChange={(e) => setInquiryName(e.target.value)}
                    placeholder="Enter your name"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-xs text-gray-800"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Phone Number</label>
                  <input
                    type="tel"
                    required
                    value={inquiryPhone}
                    onChange={(e) => setInquiryPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-xs text-gray-800"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Email (Optional)</label>
                  <input
                    type="email"
                    value={inquiryEmail}
                    onChange={(e) => setInquiryEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-xs text-gray-800"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Message</label>
                  <textarea
                    rows={3}
                    value={inquiryMessage}
                    onChange={(e) => setInquiryMessage(e.target.value)}
                    placeholder="Hi, I am interested in this property. When can I visit?"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-xs text-gray-800"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submittingInquiry}
                  className="w-full py-3.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {submittingInquiry ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <Send className="w-4 h-4" />
                      Send Inquiry
                    </>
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

