'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import ConnectionStepper from '@/components/ConnectionStepper';
import { getOptimizedImageUrl } from '@/lib/cloudinaryUrl';
import {
  Handshake,
  Calendar,
  MapPin,
  Phone,
  MessageCircle,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Clock,
  Loader2,
  Building,
  IdCard,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';

function BookingStatusBadge({
  status,
  reference,
}: {
  status?: string;
  reference?: string | null;
}) {
  if (status === 'BOOKED') {
    return (
      <span className="px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[10px] font-black inline-flex items-center gap-1 shadow-xs">
        <CheckCircle2 className="w-3.5 h-3.5" /> BOOKED
        {reference ? <span className="font-mono opacity-95">• {reference}</span> : null}
      </span>
    );
  }
  if (status === 'PENDING') {
    return (
      <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-200 text-[10px] font-black inline-flex items-center gap-1">
        <Clock className="w-3.5 h-3.5" /> Booking Pending
      </span>
    );
  }
  if (status === 'DECLINED') {
    return (
      <span className="px-2.5 py-1 rounded-full bg-red-100 text-red-700 border border-red-200 text-[10px] font-black inline-flex items-center gap-1">
        <XCircle className="w-3.5 h-3.5" /> Booking Declined
      </span>
    );
  }
  return null;
}

function OutcomeBadge({ outcome }: { outcome: string }) {
  if (outcome === 'DEAL_VERIFIED') {
    return (
      <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-black inline-flex items-center gap-1">
        <CheckCircle2 className="w-3.5 h-3.5" /> Deal Verified
      </span>
    );
  }
  if (outcome === 'UNDER_VERIFICATION') {
    return (
      <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-black inline-flex items-center gap-1">
        <AlertTriangle className="w-3.5 h-3.5" /> Under Verification
      </span>
    );
  }
  if (outcome === 'DEAL_UNSUCCESSFUL') {
    return (
      <span className="px-2.5 py-1 rounded-full bg-red-100 text-red-700 border border-red-200 text-[10px] font-black inline-flex items-center gap-1">
        <XCircle className="w-3.5 h-3.5" /> Unsuccessful
      </span>
    );
  }
  if (outcome === 'AWAITING_CONFIRMATION') {
    return (
      <span className="px-2.5 py-1 rounded-full bg-blue-100 text-blue-700 border border-blue-200 text-[10px] font-black inline-flex items-center gap-1">
        <Clock className="w-3.5 h-3.5" /> Waiting Confirmation
      </span>
    );
  }
  return (
    <span className="px-2.5 py-1 rounded-full bg-gray-100 text-gray-700 text-[10px] font-black">
      In Progress
    </span>
  );
}

function DealsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loading: authLoading, openAuthModal } = useAuth();

  const initialTab = searchParams.get('tab') === 'seller' ? 'SELLER' : 'BUYER';
  const [activeTab, setActiveTab] = useState<'BUYER' | 'SELLER'>(initialTab);
  const [buyerConnections, setBuyerConnections] = useState<any[]>([]);
  const [sellerConnections, setSellerConnections] = useState<any[]>([]);
  const [counts, setCounts] = useState<any>({
    asBuyer: 0,
    asSeller: 0,
    pendingRequests: 0,
    pendingBookings: 0,
    confirmedBookingsBuyer: 0,
    confirmedBookingsSeller: 0,
    awaitingBuyerConfirm: 0,
    awaitingSellerConfirm: 0,
  });
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [startingChatPropId, setStartingChatPropId] = useState<string | null>(null);

  const fetchDeals = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/connections');
      if (res.status === 401) return;
      const data = await res.json();
      if (data.success) {
        setBuyerConnections(data.buyerConnections || []);
        setSellerConnections(data.sellerConnections || []);
        setCounts(data.counts || {});
        // Smart default: if buyer tab empty and seller has leads, switch cleanly
        if (
          searchParams.get('tab') !== 'buyer' &&
          searchParams.get('tab') !== 'seller' &&
          (data.buyerConnections || []).length === 0 &&
          (data.sellerConnections || []).length > 0
        ) {
          setActiveTab('SELLER');
        }
      }
    } catch {
      setToast({ type: 'error', text: 'Failed to load your deals & visit requests.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!authLoading && user) {
      fetchDeals();
    } else if (!authLoading && !user) {
      setLoading(false);
    }
  }, [user, authLoading]);

  const performAction = async (connectionId: string, payload: Record<string, any>) => {
    setBusyId(connectionId);
    setToast(null);
    try {
      const res = await fetch(`/api/connections/${connectionId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok && data.success && data.connection) {
        setBuyerConnections((prev) =>
          prev.map((c) => (c.id === connectionId ? data.connection : c))
        );
        setSellerConnections((prev) =>
          prev.map((c) => (c.id === connectionId ? data.connection : c))
        );
        setToast({ type: 'success', text: data.message || 'Status updated!' });
        // Refresh counts silently
        fetchDeals();
      } else {
        setToast({ type: 'error', text: data.message || 'Could not update status.' });
      }
    } catch {
      setToast({ type: 'error', text: 'Network error updating status.' });
    } finally {
      setBusyId(null);
    }
  };

  const openPropertyChat = async (propertyId: string) => {
    setStartingChatPropId(propertyId);
    try {
      const res = await fetch('/api/chat/get-or-create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ propertyId }),
      });
      const data = await res.json();
      if (data.success && data.conversationId) {
        router.push(`/chat?id=${data.conversationId}`);
      } else {
        router.push('/chat');
      }
    } catch {
      router.push('/chat');
    } finally {
      setStartingChatPropId(null);
    }
  };

  if (!authLoading && !user) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl p-8 max-w-md w-full text-center border border-gray-100 shadow-xl">
          <div className="w-16 h-16 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto mb-4">
            <Handshake className="w-8 h-8" />
          </div>
          <h2 className="text-2xl font-black text-gray-900 mb-2">My Visits &amp; Deals</h2>
          <p className="text-sm text-gray-500 mb-6">
            Log in to track your visit requests, Lead IDs, negotiations, and confirm closed deals.
          </p>
          <button
            onClick={openAuthModal}
            className="w-full py-3.5 px-6 rounded-xl bg-blue-600 text-white font-bold text-sm hover:bg-blue-700 cursor-pointer shadow-md"
          >
            Login / Register with OTP
          </button>
        </div>
      </div>
    );
  }

  const list = activeTab === 'BUYER' ? buyerConnections : sellerConnections;

  return (
    <div className="min-h-screen py-8 px-4 sm:px-6 lg:px-8 max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-gray-900 tracking-tight flex items-center gap-2.5">
            <Handshake className="w-7 h-7 text-blue-600" />
            <span>My Visits &amp; Deals</span>
          </h1>
          <p className="text-xs sm:text-sm text-gray-500 mt-1">
            Track every connection from visit request to Lead ID and dual-confirmed deal closure.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/my-properties"
            className="px-4 py-2.5 rounded-xl bg-white border border-gray-200 text-xs font-bold text-gray-700 hover:bg-gray-50 flex items-center gap-1.5"
          >
            <Building className="w-4 h-4 text-blue-600" />
            <span>My Properties</span>
          </Link>
          <button
            onClick={fetchDeals}
            className="px-3.5 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-700 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Toast */}
      {toast && (
        <div
          className={`p-3.5 rounded-2xl text-xs font-bold flex items-center justify-between gap-2 ${
            toast.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : 'bg-red-50 text-red-700 border border-red-200'
          }`}
        >
          <span>{toast.text}</span>
          <button onClick={() => setToast(null)} className="text-xs font-black px-2 cursor-pointer">
            ✕
          </button>
        </div>
      )}

      {/* Role Tabs */}
      <div className="flex flex-wrap gap-2 p-1.5 bg-white border border-gray-200 rounded-2xl w-fit shadow-xs">
        <button
          onClick={() => setActiveTab('BUYER')}
          className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
            activeTab === 'BUYER'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-gray-600 hover:bg-gray-50'
          }`}
        >
          <span>My Visits &amp; Deals (Buyer)</span>
          <span
            className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
              activeTab === 'BUYER' ? 'bg-white/25 text-white' : 'bg-gray-100 text-gray-700'
            }`}
          >
            {buyerConnections.length}
          </span>
          {counts.awaitingBuyerConfirm > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-gray-900 text-[10px] font-black">
              {counts.awaitingBuyerConfirm} action
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('SELLER')}
          className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
            activeTab === 'SELLER'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'text-gray-600 hover:bg-gray-50'
          }`}
        >
          <span>Incoming Leads (Seller)</span>
          <span
            className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
              activeTab === 'SELLER' ? 'bg-white/25 text-white' : 'bg-gray-100 text-gray-700'
            }`}
          >
            {sellerConnections.length}
          </span>
          {counts.pendingRequests + (counts.pendingBookings || 0) + counts.awaitingSellerConfirm > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-gray-900 text-[10px] font-black">
              {(counts.pendingBookings || 0) > 0
                ? `${counts.pendingBookings} booking`
                : `${counts.pendingRequests + counts.awaitingSellerConfirm} new`}
            </span>
          )}
        </button>
      </div>

      {/* Connections List */}
      {loading ? (
        <div className="py-24 flex justify-center">
          <Loader2 className="w-8 h-8 text-blue-600 animate-spin" />
        </div>
      ) : list.length === 0 ? (
        <div className="bg-white rounded-3xl p-12 text-center border border-gray-100 shadow-xs">
          <Handshake className="w-14 h-14 text-gray-300 mx-auto mb-3" />
          <h3 className="text-lg font-black text-gray-900 mb-1">
            {activeTab === 'BUYER' ? 'No visit requests yet' : 'No incoming buyer leads yet'}
          </h3>
          <p className="text-xs text-gray-500 max-w-sm mx-auto mb-5">
            {activeTab === 'BUYER'
              ? 'Browse properties and click "Connect / Schedule Visit" to track your visit and deal here.'
              : 'When buyers request a visit on your listed properties, you can accept them and generate a Lead ID here.'}
          </p>
          <Link
            href={activeTab === 'BUYER' ? '/properties' : '/post-property'}
            className="inline-flex px-5 py-2.5 rounded-xl bg-blue-600 text-white text-xs font-bold shadow-sm hover:bg-blue-700"
          >
            {activeTab === 'BUYER' ? 'Browse Properties' : 'Post a Property'}
          </Link>
        </div>
      ) : (
        <div className="space-y-5">
          {list.map((conn) => {
            const prop = conn.property;
            const other = activeTab === 'BUYER' ? conn.owner : conn.buyer;
            const thumb = prop?.images?.[0]
              ? getOptimizedImageUrl(prop.images[0], 300)
              : 'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=300&q=80';
            const isSale = prop?.purpose === 'SALE';
            const isBusy = busyId === conn.id;
            const myConfirm = activeTab === 'BUYER' ? conn.buyerConfirmation : conn.sellerConfirmation;
            const otherConfirm = activeTab === 'BUYER' ? conn.sellerConfirmation : conn.buyerConfirmation;
            const canConfirmDeal =
              conn.stage !== 'REQUESTED' &&
              conn.stage !== 'DECLINED' &&
              conn.dealOutcome !== 'DEAL_VERIFIED';

            return (
              <div
                key={conn.id}
                className="bg-white rounded-3xl border border-gray-200/80 shadow-xs overflow-hidden"
              >
                {/* Top Summary */}
                <div className="p-5 sm:p-6 flex flex-col md:flex-row gap-5 border-b border-gray-100">
                  <img
                    src={thumb}
                    alt={prop?.title || 'Property'}
                    className="w-full md:w-40 h-28 rounded-2xl object-cover shrink-0 border border-gray-100"
                  />

                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 text-[10px] font-black uppercase">
                          {isSale ? 'Buy / Sale' : 'Rent / Workspace'}
                        </span>
                        {conn.leadId && (
                          <span className="px-2.5 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-700 text-[10px] font-black font-mono inline-flex items-center gap-1">
                            <IdCard className="w-3 h-3" /> {conn.leadId}
                          </span>
                        )}
                        <BookingStatusBadge
                          status={conn.bookingStatus}
                          reference={conn.bookingReference}
                        />
                        <OutcomeBadge outcome={conn.dealOutcome} />
                        {(prop?.status === 'SOLD' || prop?.status === 'RENTED') && (
                          <span className="px-2 py-0.5 rounded-md bg-gray-900 text-white text-[10px] font-black uppercase">
                            {prop.status}
                          </span>
                        )}
                      </div>
                      <span className="text-sm font-black text-blue-600">{prop?.priceDisplay}</span>
                    </div>

                    <Link
                      href={`/properties/${prop?.id}`}
                      className="text-base font-black text-gray-900 hover:text-blue-600 flex items-center gap-1.5"
                    >
                      <span className="truncate">{prop?.title}</span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0 text-gray-400" />
                    </Link>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500">
                      <span className="flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-gray-400" />
                        {prop?.locality}, {prop?.city}
                      </span>
                      <span>
                        {activeTab === 'BUYER' ? 'Owner' : 'Buyer'}:{' '}
                        <strong className="text-gray-800">
                          {other?.name || other?.email?.split('@')[0]}
                        </strong>
                      </span>
                      {conn.visitDate && (
                        <span className="flex items-center gap-1 text-blue-700 font-semibold">
                          <Calendar className="w-3.5 h-3.5" />
                          Visit: {conn.visitDate}
                          {conn.visitTimeSlot ? ` (${conn.visitTimeSlot})` : ''}
                        </span>
                      )}
                    </div>

                    {(conn.buyerNote || conn.sellerNote) && (
                      <div className="text-[11px] text-gray-600 bg-gray-50 rounded-xl p-2.5 border border-gray-100 space-y-0.5">
                        {conn.buyerNote && (
                          <div>
                            <strong>Buyer Note:</strong> {conn.buyerNote}
                          </div>
                        )}
                        {conn.sellerNote && (
                          <div>
                            <strong>Seller Note:</strong> {conn.sellerNote}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Quick Contact Buttons */}
                  <div className="flex md:flex-col gap-2 shrink-0">
                    <button
                      onClick={() => openPropertyChat(prop?.id)}
                      disabled={startingChatPropId === prop?.id}
                      className="flex-1 md:flex-none px-4 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>Chat</span>
                    </button>
                    {(other?.phone || prop?.ownerPhone) && (
                      <a
                        href={`tel:${activeTab === 'BUYER' ? prop?.ownerPhone || other?.phone : other?.phone}`}
                        className="flex-1 md:flex-none px-4 py-2 rounded-xl border border-gray-200 hover:bg-gray-50 text-gray-700 text-xs font-bold flex items-center justify-center gap-1.5"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        <span>Call</span>
                      </a>
                    )}
                  </div>
                </div>

                {/* 5-Step Progress Tracker */}
                <div className="px-5 sm:px-6 py-4 bg-gray-50/60 border-b border-gray-100">
                  <ConnectionStepper
                    stage={conn.stage}
                    dealOutcome={conn.dealOutcome}
                    leadId={conn.leadId}
                  />
                </div>

                {/* Action Controls per Stage */}
                <div className="p-5 sm:p-6 space-y-4">
                  {/* Booking Confirmation Flow (Seller Side) */}
                  {activeTab === 'SELLER' &&
                    conn.bookingStatus === 'PENDING' &&
                    prop?.status !== 'SOLD' &&
                    prop?.status !== 'RENTED' && (
                      <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-50 to-emerald-50 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="text-xs text-gray-900">
                          <strong className="block text-sm text-emerald-900">
                            Booking Request Waiting for Your Confirmation
                          </strong>
                          Confirm this booking to mark the buyer&apos;s status as{' '}
                          <strong>BOOKED</strong> and send them an instant confirmation notification.
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            disabled={isBusy}
                            onClick={() => performAction(conn.id, { action: 'CONFIRM_BOOKING' })}
                            className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black cursor-pointer disabled:opacity-50 shadow-sm"
                          >
                            {isBusy ? 'Processing...' : 'Confirm Booking'}
                          </button>
                          <button
                            disabled={isBusy}
                            onClick={() => performAction(conn.id, { action: 'DECLINE_BOOKING' })}
                            className="px-4 py-2.5 rounded-xl bg-white border border-red-200 text-red-600 hover:bg-red-50 text-xs font-bold cursor-pointer disabled:opacity-50"
                          >
                            Decline Booking
                          </button>
                        </div>
                      </div>
                    )}

                  {/* BOOKED Status Confirmation Banner (Both Buyer & Seller) */}
                  {conn.bookingStatus === 'BOOKED' && (
                    <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-300 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 text-emerald-900">
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                        <div className="text-xs">
                          <div className="font-black text-sm flex flex-wrap items-center gap-2">
                            <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[11px] font-black">
                              BOOKED
                            </span>
                            <span>
                              {activeTab === 'BUYER'
                                ? 'Booking Confirmed by Owner!'
                                : 'You Confirmed This Booking'}
                            </span>
                          </div>
                          <div className="text-emerald-800 mt-0.5">
                            {conn.bookingReference && (
                              <span className="font-mono font-bold mr-2">
                                Ref: {conn.bookingReference}
                              </span>
                            )}
                            {conn.bookingConfirmedAt &&
                              `Confirmed on ${new Date(conn.bookingConfirmedAt).toLocaleDateString('en-IN')}`}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Booking Pending Notice (Buyer Side) */}
                  {activeTab === 'BUYER' && conn.bookingStatus === 'PENDING' && (
                    <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-semibold flex items-center gap-2">
                      <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>
                        Booking request sent! Waiting for the owner to confirm — once confirmed, your status will change to{' '}
                        <strong>BOOKED</strong> and you&apos;ll receive a notification.
                      </span>
                    </div>
                  )}

                  {/* Send Booking Request Button (Buyer Side when NONE or DECLINED) */}
                  {activeTab === 'BUYER' &&
                    (conn.bookingStatus === 'NONE' || conn.bookingStatus === 'DECLINED' || !conn.bookingStatus) &&
                    prop?.status !== 'SOLD' &&
                    prop?.status !== 'RENTED' &&
                    conn.dealOutcome !== 'DEAL_VERIFIED' && (
                      <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
                        <div className="text-xs text-emerald-900 font-medium">
                          {conn.bookingStatus === 'DECLINED'
                            ? 'Your previous booking request was declined. You can send a new request after discussing with the owner.'
                            : 'Ready to reserve this property? Send a booking request for owner confirmation.'}
                        </div>
                        <button
                          disabled={isBusy}
                          onClick={() => performAction(conn.id, { action: 'REQUEST_BOOKING' })}
                          className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black cursor-pointer disabled:opacity-50 shrink-0"
                        >
                          {isBusy ? 'Sending...' : 'Send Request for Booking'}
                        </button>
                      </div>
                    )}

                  {/* Step 3: Seller Accept / Decline Visit Request */}
                  {activeTab === 'SELLER' &&
                    conn.stage === 'REQUESTED' &&
                    conn.bookingStatus !== 'PENDING' && (
                    <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="text-xs text-amber-900">
                        <strong className="block text-sm">New Buyer Request Waiting</strong>
                        Accept this request to generate a Unique Lead ID and start visit tracking.
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          disabled={isBusy}
                          onClick={() => performAction(conn.id, { action: 'ACCEPT' })}
                          className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          {isBusy ? 'Processing...' : 'Accept & Generate Lead ID'}
                        </button>
                        <button
                          disabled={isBusy}
                          onClick={() => performAction(conn.id, { action: 'DECLINE' })}
                          className="px-4 py-2.5 rounded-xl bg-white border border-red-200 text-red-600 hover:bg-red-50 text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  )}

                  {activeTab === 'BUYER' &&
                    conn.stage === 'REQUESTED' &&
                    conn.bookingStatus !== 'PENDING' && (
                    <div className="p-3.5 rounded-2xl bg-blue-50 border border-blue-200 text-xs text-blue-900 font-semibold flex items-center gap-2">
                      <Clock className="w-4 h-4 text-blue-600 shrink-0" />
                      <span>
                        Request sent! Waiting for the seller to accept and generate your Unique Lead ID.
                      </span>
                    </div>
                  )}

                  {conn.stage === 'DECLINED' && (
                    <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-xs text-red-800 font-semibold">
                      This visit request was declined by the seller.
                    </div>
                  )}

                  {/* Step 4: Quick Visit & Negotiation Progress Chips */}
                  {conn.stage !== 'REQUESTED' &&
                    conn.stage !== 'DECLINED' &&
                    conn.dealOutcome !== 'DEAL_VERIFIED' && (
                      <div className="space-y-2">
                        <div className="text-[11px] font-black text-gray-500 uppercase tracking-wide">
                          Step 4: Update Visit &amp; Negotiation Status
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {[
                            { id: 'VISIT_SCHEDULED', label: 'Visit Scheduled' },
                            { id: 'VISIT_COMPLETED', label: 'Visit Completed ✓' },
                            { id: 'NEGOTIATING', label: 'Price Negotiation' },
                            { id: 'PRICE_AGREED', label: 'Final Price Agreed' },
                          ].map((st) => {
                            const active = conn.negotiationStatus === st.id;
                            return (
                              <button
                                key={st.id}
                                disabled={isBusy}
                                onClick={() =>
                                  performAction(conn.id, {
                                    action: 'UPDATE_STAGE',
                                    negotiationStatus: st.id,
                                  })
                                }
                                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer disabled:opacity-50 ${
                                  active
                                    ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                                    : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                                }`}
                              >
                                {st.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                  {/* Step 5: Dual Confirmation System */}
                  {canConfirmDeal && (
                    <div className="p-4 rounded-2xl bg-gradient-to-br from-emerald-50/80 to-blue-50/70 border border-emerald-200/80 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-black text-gray-900">
                            Step 5: Dual Confirmation System
                          </div>
                          <p className="text-[11px] text-gray-600">
                            When both Seller and Buyer confirm YES, the deal is verified and this property automatically becomes unavailable.
                          </p>
                        </div>
                        <div className="flex items-center gap-2 text-[10px] font-black">
                          <span className="px-2 py-0.5 rounded bg-white border border-gray-200">
                            Seller: {conn.sellerConfirmation}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-white border border-gray-200">
                            Buyer: {conn.buyerConfirmation}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          disabled={isBusy}
                          onClick={() =>
                            performAction(conn.id, {
                              action: 'CONFIRM_DEAL',
                              confirmation: 'YES',
                            })
                          }
                          className={`px-4 py-2.5 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer transition-all disabled:opacity-50 shadow-sm ${
                            myConfirm === 'YES'
                              ? 'bg-emerald-700 text-white ring-2 ring-emerald-300'
                              : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          }`}
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>
                            {activeTab === 'SELLER'
                              ? 'Deal Successfully Closed'
                              : isSale
                              ? 'Yes, I Purchased This Property'
                              : 'Yes, I Rented This Property'}
                          </span>
                        </button>

                        <button
                          disabled={isBusy}
                          onClick={() =>
                            performAction(conn.id, {
                              action: 'CONFIRM_DEAL',
                              confirmation: 'NO',
                            })
                          }
                          className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all disabled:opacity-50 border ${
                            myConfirm === 'NO'
                              ? 'bg-red-600 text-white border-red-600'
                              : 'bg-white text-red-600 border-red-200 hover:bg-red-50'
                          }`}
                        >
                          <XCircle className="w-4 h-4" />
                          <span>
                            {activeTab === 'SELLER' ? 'Not Closed' : 'No, Deal Did Not Close'}
                          </span>
                        </button>
                      </div>

                      {myConfirm !== 'PENDING' && otherConfirm === 'PENDING' && (
                        <p className="text-[11px] font-semibold text-blue-700">
                          You confirmed <strong>{myConfirm}</strong> — waiting for the{' '}
                          {activeTab === 'SELLER' ? 'buyer' : 'seller'} to confirm.
                        </p>
                      )}
                      {conn.dealOutcome === 'UNDER_VERIFICATION' && (
                        <p className="text-[11px] font-bold text-amber-800">
                          ⚠ Responses differ (one YES, one NO). Status is Under Verification — our review team will verify and finalize it.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Verified Success Card */}
                  {conn.dealOutcome === 'DEAL_VERIFIED' && (
                    <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 text-emerald-900">
                        <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
                        <div className="text-xs">
                          <div className="font-black text-sm">
                            Deal Verified! Both Buyer &amp; Seller Confirmed
                          </div>
                          <div className="text-emerald-700">
                            This property is now marked <strong>{prop?.status}</strong> (unavailable).
                            {activeTab === 'SELLER'
                              ? ' You can re-list it as Available anytime from My Properties.'
                              : ''}
                          </div>
                        </div>
                      </div>
                      {activeTab === 'SELLER' && (
                        <Link
                          href="/my-properties"
                          className="px-4 py-2 rounded-xl bg-white border border-emerald-200 text-emerald-700 text-xs font-bold hover:bg-emerald-100"
                        >
                          Manage Availability
                        </Link>
                      )}
                    </div>
                  )}

                  {conn.adminResolutionNote && (
                    <div className="text-[11px] text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-xl p-2.5">
                      <strong>Review Team Note:</strong> {conn.adminResolutionNote}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function DealsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[70vh] flex items-center justify-center">
          <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
        </div>
      }
    >
      <DealsContent />
    </Suspense>
  );
}
