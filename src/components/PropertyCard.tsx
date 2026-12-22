'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Heart,
  CheckCircle2,
  Bed,
  Maximize2,
  MapPin,
  Sparkles,
  Video,
  ShieldCheck,
  Briefcase,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { getOptimizedImageUrl, getResponsiveSrcSet } from '@/lib/cloudinaryUrl';

export interface PropertyData {
  id: string;
  title: string;
  propertyType: string;
  purpose: 'RENT' | 'SALE';
  listingCategory?: string | null;
  directBookable?: boolean;
  bhk: string;
  carpetArea?: number | null;
  furnishing: string;
  priceValue: number;
  priceDisplay: string;
  bedrooms: number;
  bathrooms: number;
  locality: string;
  city: string;
  state?: string | null;
  images: string[];
  verified: boolean;
  featured: boolean;
  status: string;
  aiVerificationStatus?: string | null;
  aiVerificationScore?: number | null;
  liveVerificationMethod?: string | null;
  liveVerified?: boolean;
}

const WORKSPACE_TYPES = new Set(['Office', 'Shop', 'Workspace', 'Co-working']);

export default function PropertyCard({ property }: { property: PropertyData }) {
  const { user, openAuthModal } = useAuth();
  const [isFavorite, setIsFavorite] = useState(false);
  const [favLoading, setFavLoading] = useState(false);

  const toggleFavorite = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (!user) {
      openAuthModal();
      return;
    }

    setFavLoading(true);
    try {
      const res = await fetch(`/api/properties/${property.id}/favorite`, {
        method: 'POST',
      });
      const data = await res.json();
      if (data.success) {
        setIsFavorite(data.isFavorite);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setFavLoading(false);
    }
  };

  const rawImage =
    property.images && property.images.length > 0
      ? property.images[0]
      : 'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=800&q=80';

  const mainImage = getOptimizedImageUrl(rawImage, 640, {
    quality: 'auto:good',
    crop: 'fill',
    enhance: rawImage.includes('res.cloudinary.com'),
  });
  const srcSet = getResponsiveSrcSet(rawImage, [420, 640, 960], {
    quality: 'auto:good',
    crop: 'fill',
    enhance: rawImage.includes('res.cloudinary.com'),
  });

  const isWorkspace =
    property.listingCategory === 'WORKSPACE' ||
    property.listingCategory === 'COMMERCIAL' ||
    WORKSPACE_TYPES.has(property.propertyType);
  const isAiVerified = property.aiVerificationStatus === 'VERIFIED';
  const isLiveVerified = Boolean(property.liveVerified);

  return (
    <div className="group bg-white rounded-3xl overflow-hidden border border-gray-100 shadow-sm hover:shadow-xl transition-all duration-300 flex flex-col">
      {/* Property Image & Overlays */}
      <div className="relative aspect-[16/10] overflow-hidden bg-gray-100">
        <img
          src={mainImage}
          srcSet={srcSet}
          sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
          alt={property.title}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
          loading="lazy"
          decoding="async"
        />

        {/* Purpose / Category Badge */}
        <div className="absolute top-3.5 left-3.5 flex flex-wrap items-center gap-1.5">
          <span
            className={`px-2.5 py-1 rounded-xl text-[11px] font-black tracking-wide uppercase shadow-sm ${
              isWorkspace
                ? 'bg-indigo-600 text-white'
                : property.purpose === 'SALE'
                ? 'bg-blue-600 text-white'
                : 'bg-white text-emerald-700 border border-emerald-100'
            }`}
          >
            {isWorkspace
              ? 'Workspace'
              : property.purpose === 'SALE'
              ? 'For Sale'
              : 'For Rent'}
          </span>

          {property.featured && (
            <span className="px-2 py-1 rounded-xl text-[11px] font-bold bg-amber-500 text-white flex items-center gap-1 shadow-sm">
              <Sparkles className="w-3 h-3" />
              Featured
            </span>
          )}
        </div>

        {/* Favorite Heart Button */}
        <button
          onClick={toggleFavorite}
          disabled={favLoading}
          aria-label="Save Property"
          className="absolute top-3.5 right-3.5 w-9 h-9 rounded-full bg-white/90 hover:bg-white backdrop-blur-md flex items-center justify-center text-gray-600 hover:text-red-500 transition-colors shadow-sm cursor-pointer"
        >
          <Heart
            className={`w-4 h-4 transition-colors ${
              isFavorite ? 'fill-red-500 text-red-500' : 'text-gray-600'
            }`}
          />
        </button>

        {/* AI & Live Verification Trust Badges */}
        {(isLiveVerified || isAiVerified || property.verified) && (
          <div className="absolute bottom-2.5 left-2.5 right-2.5 flex flex-wrap items-center gap-1.5">
            {isLiveVerified && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-600/95 backdrop-blur-sm text-white text-[10px] font-bold shadow-xs">
                <Video className="w-3 h-3" />
                {property.liveVerificationMethod === 'LIVE_VIDEO' ? 'Live Video' : 'Live Verified'}
              </span>
            )}
            {(isAiVerified || property.verified) && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-blue-600/95 backdrop-blur-sm text-white text-[10px] font-bold shadow-xs">
                {isAiVerified ? (
                  <>
                    <ShieldCheck className="w-3 h-3" />
                    AI {property.aiVerificationScore ? `${property.aiVerificationScore}%` : 'Verified'}
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3 h-3" />
                    Verified
                  </>
                )}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Property Details Content */}
      <div className="p-5 flex-1 flex flex-col justify-between">
        <div>
          {/* Price */}
          <div className="flex items-baseline justify-between mb-1.5">
            <span className="text-xl font-black text-gray-900 tracking-tight">
              {property.priceDisplay}
            </span>
            <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-gray-100 text-gray-600 inline-flex items-center gap-1">
              {isWorkspace && <Briefcase className="w-3 h-3 text-indigo-600" />}
              {property.propertyType}
            </span>
          </div>

          {/* Title */}
          <Link href={`/properties/${property.id}`} className="block">
            <h3 className="font-bold text-gray-900 text-base line-clamp-1 hover:text-blue-600 transition-colors">
              {property.title}
            </h3>
          </Link>

          {/* Location */}
          <p className="flex items-center gap-1 text-xs text-gray-500 mt-1 mb-3.5">
            <MapPin className="w-3.5 h-3.5 text-gray-400 shrink-0" />
            <span className="truncate">
              {property.locality}, {property.city}
            </span>
          </p>

          {/* Specs Bar */}
          <div className="flex items-center gap-3 py-2.5 px-3 rounded-2xl bg-gray-50 text-xs text-gray-700 font-semibold mb-4 border border-gray-100">
            <div className="flex items-center gap-1 shrink-0">
              {isWorkspace ? (
                <Briefcase className="w-3.5 h-3.5 text-indigo-600" />
              ) : (
                <Bed className="w-3.5 h-3.5 text-blue-600" />
              )}
              <span>{property.bhk}</span>
            </div>
            <span className="text-gray-300">•</span>
            {property.carpetArea && (
              <>
                <div className="flex items-center gap-1 shrink-0">
                  <Maximize2 className="w-3.5 h-3.5 text-blue-600" />
                  <span>{property.carpetArea} sq.ft</span>
                </div>
                <span className="text-gray-300">•</span>
              </>
            )}
            <span className="truncate">{property.furnishing}</span>
          </div>
        </div>

        {/* Action Link */}
        <div className="pt-2 border-t border-gray-100 flex items-center justify-between">
          <span className="text-xs text-emerald-700 font-semibold">
            {isWorkspace
              ? 'Direct Workspace'
              : property.purpose === 'RENT'
              ? 'Direct Rent'
              : 'Ready to move'}
          </span>
          <Link
            href={`/properties/${property.id}`}
            className="text-xs font-bold text-blue-600 hover:text-blue-700 transition-colors"
          >
            {isWorkspace ? 'Book / View →' : property.purpose === 'RENT' ? 'Rent Now →' : 'View Details →'}
          </Link>
        </div>
      </div>
    </div>
  );
}
