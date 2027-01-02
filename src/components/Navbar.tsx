'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import {
  PlusCircle,
  Shield,
  User as UserIcon,
  LogOut,
  Building,
  Menu,
  X,
  MapPin,
  ChevronDown,
  MessageCircle,
  Bell,
  BellRing,
  BellOff,
  Check,
  CheckCircle2,
  ChevronRight,
  Camera,
  Handshake,
} from 'lucide-react';
import { notificationManager } from '@/lib/browserNotifications';
import { BHUMIE_LOGO_URL, BHUMIE_LOGO_SRCSET } from '@/lib/cloudinaryUrl';

export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, openAuthModal, logout } = useAuth();

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [citySelectorOpen, setCitySelectorOpen] = useState(false);
  const [selectedCity, setSelectedCity] = useState('New Delhi');

  // Notification states
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [chatUnreadCount, setChatUnreadCount] = useState(0);
  const [notifUnreadCount, setNotifUnreadCount] = useState(0);
  const [notificationsList, setNotificationsList] = useState<any[]>([]);
  const [unreadList, setUnreadList] = useState<any[]>([]);
  const [notifPermission, setNotifPermission] = useState<string>('default');

  const notifRef = useRef<HTMLDivElement>(null);
  const mobileNotifRef = useRef<HTMLDivElement>(null);
  const lastUnreadCountRef = useRef<number | null>(null);
  const lastNotifUnreadCountRef = useRef<number | null>(null);

  // Check notification permission on mount
  useEffect(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setNotifPermission(Notification.permission);
    }
  }, []);

  // Hide User Portal Navbar completely on Admin Portal
  if (pathname?.startsWith('/admin')) {
    return null;
  }

  // Poll for unread chats & booking/deal notifications
  useEffect(() => {
    if (!user) {
      setUnreadCount(0);
      setChatUnreadCount(0);
      setNotifUnreadCount(0);
      setNotificationsList([]);
      setUnreadList([]);
      lastUnreadCountRef.current = null;
      lastNotifUnreadCountRef.current = null;
      return;
    }

    const fetchUnread = async () => {
      try {
        const res = await fetch('/api/chat/unread-count');
        if (res.ok) {
          const data = await res.json();
          if (data.success) {
            const totalCount = data.unreadCount || 0;
            const chatCount =
              typeof data.chatUnreadCount === 'number' ? data.chatUnreadCount : totalCount;
            const appNotifUnread = data.notifUnreadCount || 0;
            const appNotifs = Array.isArray(data.notifications) ? data.notifications : [];
            const recent = data.recentUnread || [];

            // Detect new booking/deal notification: fire system notification and sound chime!
            if (
              lastNotifUnreadCountRef.current !== null &&
              appNotifUnread > lastNotifUnreadCountRef.current &&
              appNotifs.length > 0
            ) {
              const latestNotif = appNotifs.find((n: any) => !n.isRead) || appNotifs[0];
              if (latestNotif) {
                notificationManager.sendNotification({
                  title: `Bhumie: ${latestNotif.title}`,
                  body: latestNotif.message,
                  icon: '/favicon.ico',
                  tag: `notif-${latestNotif.id}`,
                  onClick: () => {
                    fetch('/api/notifications', {
                      method: 'PATCH',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ id: latestNotif.id }),
                    }).catch(() => {});
                    if (latestNotif.link) router.push(latestNotif.link);
                  },
                });
              }
            } else if (
              !pathname?.startsWith('/chat') &&
              lastUnreadCountRef.current !== null &&
              chatCount > lastUnreadCountRef.current &&
              recent.length > 0
            ) {
              // Detect new incoming chat message (skip toast while already viewing /chat)
              const latest = recent[0];
              notificationManager.sendNotification({
                title: `Bhumie: New message from ${latest.otherUserName || 'User'}`,
                body: latest.lastMessage || 'You received a new message',
                icon: latest.propertyImage || '/favicon.ico',
                tag: `chat-${latest.id}`,
                onClick: () => router.push(`/chat?id=${latest.id}`),
              });
            }

            lastUnreadCountRef.current = chatCount;
            lastNotifUnreadCountRef.current = appNotifUnread;
            setUnreadCount(totalCount);
            setChatUnreadCount(chatCount);
            setNotifUnreadCount(appNotifUnread);
            setNotificationsList(appNotifs);
            setUnreadList(recent);
          }
        }
      } catch {
        // silent fail on network blip
      }
    };

    fetchUnread();
    const interval = setInterval(fetchUnread, 10000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        fetchUnread();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [user, pathname]);

  // Close notification popover when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        notifRef.current &&
        !notifRef.current.contains(event.target as Node) &&
        mobileNotifRef.current &&
        !mobileNotifRef.current.contains(event.target as Node)
      ) {
        setNotificationsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const cities = ['New Delhi', 'Noida', 'Gurgaon', 'Greater Noida', 'Faridabad', 'Ghaziabad'];

  const handleOpenConversation = (conversationId: string) => {
    setNotificationsOpen(false);
    setMobileMenuOpen(false);
    router.push(`/chat?id=${conversationId}`);
  };

  const handleOpenNotification = (item: any) => {
    setNotificationsOpen(false);
    setMobileMenuOpen(false);
    if (!item.isRead) {
      setNotificationsList((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, isRead: true } : n))
      );
      setNotifUnreadCount((prev) => Math.max(0, prev - 1));
      setUnreadCount((prev) => Math.max(0, prev - 1));
      if (lastNotifUnreadCountRef.current !== null) {
        lastNotifUnreadCountRef.current = Math.max(0, lastNotifUnreadCountRef.current - 1);
      }
      fetch('/api/notifications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id }),
      }).catch(() => {});
    }
    if (item.link) {
      router.push(item.link);
    }
  };

  const handleMarkAllRead = () => {
    setNotificationsList((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setNotifUnreadCount(0);
    setUnreadCount(chatUnreadCount);
    lastNotifUnreadCountRef.current = 0;
    fetch('/api/notifications', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ markAll: true }),
    }).catch(() => {});
  };

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-gray-100 shadow-xs">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-20">
          {/* Logo & City Selector */}
          <div className="flex items-center gap-6">
            <Link href="/" className="flex items-center group shrink-0" aria-label="Bhumie Real Estate Home">
              <img
                src={BHUMIE_LOGO_URL}
                srcSet={BHUMIE_LOGO_SRCSET}
                sizes="(max-width: 640px) 110px, 128px"
                width={121}
                height={44}
                alt="Bhumie Real Estate"
                fetchPriority="high"
                decoding="async"
                className="h-10 sm:h-11 w-auto object-contain mix-blend-multiply group-hover:scale-[1.03] transition-transform"
              />
            </Link>

            {/* City Selector Pill */}
            <div className="relative hidden md:block">
              <button
                onClick={() => setCitySelectorOpen(!citySelectorOpen)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-gray-50 hover:bg-gray-100 text-xs font-bold text-gray-700 transition-colors border border-gray-200 cursor-pointer"
              >
                <MapPin className="w-3.5 h-3.5 text-blue-600" />
                <span>{selectedCity}</span>
                <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
              </button>

              {citySelectorOpen && (
                <div className="absolute top-full left-0 mt-2 w-48 bg-white rounded-2xl shadow-xl border border-gray-100 p-2 z-50 animate-in fade-in slide-in-from-top-2">
                  <div className="text-[11px] font-bold text-gray-400 px-3 py-1 uppercase">Select City</div>
                  {cities.map((c) => (
                    <button
                      key={c}
                      onClick={() => {
                        setSelectedCity(c);
                        setCitySelectorOpen(false);
                      }}
                      className={`w-full text-left px-3 py-2 text-xs font-semibold rounded-xl transition-colors cursor-pointer ${
                        selectedCity === c
                          ? 'bg-blue-50 text-blue-600 font-bold'
                          : 'text-gray-700 hover:bg-gray-50'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Nav Navigation Links (Desktop) */}
          <nav className="hidden md:flex items-center gap-7">
            <Link
              href="/properties"
              className="text-sm font-bold text-gray-600 hover:text-blue-600 transition-colors"
            >
              Browse Properties
            </Link>
            <Link
              href="/properties?purpose=RENT"
              className="text-sm font-bold text-gray-600 hover:text-blue-600 transition-colors"
            >
              For Rent
            </Link>
            <Link
              href="/properties?category=WORKSPACE"
              className="text-sm font-bold text-gray-600 hover:text-indigo-600 transition-colors"
            >
              Workspace
            </Link>
            <Link
              href="/properties?purpose=SALE"
              className="text-sm font-bold text-gray-600 hover:text-blue-600 transition-colors"
            >
              For Sale
            </Link>
            <Link
              href="/chat"
              className="text-sm font-bold text-gray-600 hover:text-blue-600 transition-colors flex items-center gap-1.5 relative"
            >
              <MessageCircle className="w-4 h-4 text-blue-600" />
              <span>Messages</span>
              {chatUnreadCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-black leading-none animate-pulse">
                  {chatUnreadCount > 99 ? '99+' : chatUnreadCount}
                </span>
              )}
            </Link>
          </nav>

          {/* Right Action Buttons */}
          <div className="hidden md:flex items-center gap-3">
            {user?.role === 'ADMIN' && (
              <Link
                href="/admin"
                className="px-3.5 py-2.5 rounded-xl border border-gray-200 hover:border-gray-300 text-xs font-bold text-gray-700 hover:bg-gray-50 flex items-center gap-1.5 transition-all"
              >
                <Shield className="w-4 h-4 text-gray-500" />
                Admin Portal
              </Link>
            )}

            {/* Notification Bell Button (Desktop) */}
            <div ref={notifRef} className="relative">
              <button
                type="button"
                onClick={() => setNotificationsOpen(!notificationsOpen)}
                className="relative w-10 h-10 rounded-full bg-white hover:bg-gray-50 border border-gray-200 flex items-center justify-center text-blue-600 shadow-xs transition-all cursor-pointer hover:scale-105"
                title="Notifications & Unread Chats"
              >
                <Bell className={`w-5 h-5 ${unreadCount > 0 ? 'text-blue-600' : 'text-gray-500'}`} />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 px-1.5 min-w-[19px] h-[19px] rounded-full bg-red-600 text-white text-[10px] font-black flex items-center justify-center shadow-md animate-pulse">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </button>

              {/* Notification Popover Dropdown */}
              {notificationsOpen && (
                <div className="absolute right-0 top-full mt-2 w-80 sm:w-96 bg-white rounded-3xl shadow-2xl border border-gray-100 p-0 z-50 overflow-hidden animate-in fade-in slide-in-from-top-2">
                  <div className="p-4 border-b border-gray-100 flex items-center justify-between bg-gray-50/70">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-lg bg-blue-100 text-blue-600 flex items-center justify-center">
                        <Bell className="w-4 h-4" />
                      </div>
                      <h4 className="font-black text-gray-900 text-xs sm:text-sm">
                        Notifications
                      </h4>
                    </div>
                    <div className="flex items-center gap-2">
                      {notifUnreadCount > 0 && (
                        <button
                          type="button"
                          onClick={handleMarkAllRead}
                          className="text-[10px] font-bold text-blue-600 hover:underline cursor-pointer"
                        >
                          Mark all read
                        </button>
                      )}
                      {unreadCount > 0 ? (
                        <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 text-[10px] font-black">
                          {unreadCount} Unread
                        </span>
                      ) : (
                        <span className="text-[11px] font-semibold text-emerald-600 flex items-center gap-1">
                          <Check className="w-3.5 h-3.5" /> All Caught Up
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Enable System Push / Alerts Button */}
                  {notifPermission === 'default' && (
                    <div className="p-2.5 bg-blue-50/90 border-b border-blue-100 flex items-center justify-between text-xs">
                      <div className="flex items-center gap-1.5 text-blue-800 font-semibold text-[11px]">
                        <BellRing className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                        <span>Enable instant sound & push alerts</span>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          const granted = await notificationManager.requestPermission();
                          setNotifPermission(granted ? 'granted' : 'denied');
                        }}
                        className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white font-bold text-[10px] rounded-lg shadow-xs cursor-pointer"
                      >
                        Enable
                      </button>
                    </div>
                  )}

                  <div className="max-h-80 overflow-y-auto divide-y divide-gray-100">
                    {notificationsList.length > 0 && (
                      <div>
                        <div className="px-3.5 py-1.5 bg-gray-50/80 text-[10px] font-black uppercase tracking-wider text-gray-500">
                          Booking &amp; Deal Updates
                        </div>
                        <div className="divide-y divide-gray-100">
                          {notificationsList.map((notif) => {
                            const isBooked = notif.type === 'BOOKING_CONFIRMED' || notif.type === 'DEAL_VERIFIED';
                            const isDeclined = notif.type === 'BOOKING_DECLINED' || notif.type === 'REQUEST_DECLINED';
                            return (
                              <div
                                key={notif.id}
                                onClick={() => handleOpenNotification(notif)}
                                className={`p-3.5 cursor-pointer flex items-start gap-3 transition-colors ${
                                  !notif.isRead
                                    ? isBooked
                                      ? 'bg-emerald-50/70 hover:bg-emerald-50'
                                      : 'bg-blue-50/50 hover:bg-blue-50'
                                    : 'hover:bg-gray-50'
                                }`}
                              >
                                <div
                                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                                    isBooked
                                      ? 'bg-emerald-600 text-white'
                                      : isDeclined
                                      ? 'bg-red-100 text-red-600'
                                      : 'bg-blue-100 text-blue-700'
                                  }`}
                                >
                                  {isBooked ? (
                                    <CheckCircle2 className="w-4 h-4" />
                                  ) : (
                                    <Handshake className="w-4 h-4" />
                                  )}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center justify-between gap-2">
                                    <p className="text-xs font-black text-gray-900 truncate flex items-center gap-1.5">
                                      <span>{notif.title}</span>
                                      {!notif.isRead && (
                                        <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" />
                                      )}
                                    </p>
                                    <span className="text-[10px] text-gray-400 shrink-0">
                                      {new Date(notif.createdAt).toLocaleTimeString([], {
                                        hour: '2-digit',
                                        minute: '2-digit',
                                      })}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-gray-600 leading-snug mt-0.5">
                                    {notif.message}
                                  </p>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {unreadList.length > 0 && (
                      <div>
                        <div className="px-3.5 py-1.5 bg-gray-50/80 text-[10px] font-black uppercase tracking-wider text-gray-500">
                          Unread Chat Messages
                        </div>
                        <div className="divide-y divide-gray-100">
                          {unreadList.map((item) => (
                            <div
                              key={item.id}
                              onClick={() => handleOpenConversation(item.id)}
                              className="p-3.5 hover:bg-blue-50/60 transition-colors cursor-pointer flex items-start gap-3"
                            >
                              <div className="relative shrink-0">
                                {item.propertyImage ? (
                                  <img
                                    src={item.propertyImage}
                                    alt=""
                                    className="w-10 h-10 rounded-xl object-cover border border-gray-200"
                                  />
                                ) : (
                                  <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-600 font-bold flex items-center justify-center text-sm">
                                    {item.otherUserName ? item.otherUserName[0] : 'U'}
                                  </div>
                                )}
                                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-600 text-white text-[9px] font-black flex items-center justify-center">
                                  {item.unreadCount}
                                </span>
                              </div>

                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between gap-1">
                                  <p className="text-xs font-black text-gray-900 truncate">
                                    {item.otherUserName}
                                  </p>
                                  <span className="text-[10px] text-gray-400 shrink-0">
                                    {new Date(item.lastMessageAt).toLocaleTimeString([], {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}
                                  </span>
                                </div>
                                <p className="text-[11px] text-gray-500 truncate font-medium">
                                  {item.propertyTitle}
                                </p>
                                <p className="text-xs text-blue-700 font-semibold truncate mt-0.5">
                                  "{item.lastMessage}"
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {notificationsList.length === 0 && unreadList.length === 0 && (
                      <div className="p-8 text-center">
                        <BellOff className="w-8 h-8 text-gray-300 mx-auto mb-2" />
                        <p className="text-xs font-bold text-gray-800">No new notifications</p>
                        <p className="text-[11px] text-gray-400 mt-0.5">
                          Booking confirmations and unread chat messages will show here.
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 divide-x divide-gray-200 bg-gray-50 border-t border-gray-100">
                    <Link
                      href="/deals"
                      onClick={() => setNotificationsOpen(false)}
                      className="p-3 hover:bg-emerald-50 text-center text-xs font-bold text-emerald-700 transition-colors"
                    >
                      Deals &amp; Bookings →
                    </Link>
                    <Link
                      href="/chat"
                      onClick={() => setNotificationsOpen(false)}
                      className="p-3 hover:bg-blue-50 text-center text-xs font-bold text-blue-600 transition-colors"
                    >
                      Messages →
                    </Link>
                  </div>
                </div>
              )}
            </div>

            <Link
              href="/post-property"
              className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md shadow-blue-500/20 flex items-center gap-2 transition-all hover:scale-102 cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" />
              Post Property
            </Link>

            {user ? (
              <div className="relative">
                <button
                  onClick={() => setDropdownOpen(!dropdownOpen)}
                  className="flex items-center gap-2 px-3 py-2 rounded-xl bg-gray-50 hover:bg-gray-100 border border-gray-200 transition-all cursor-pointer"
                >
                  {user.avatar ? (
                    <img
                      src={user.avatar}
                      alt={user.name || 'User'}
                      className="w-7 h-7 rounded-lg object-cover border border-gray-200"
                    />
                  ) : (
                    <div className="w-7 h-7 rounded-lg bg-blue-100 text-blue-700 font-bold flex items-center justify-center text-xs">
                      {user.name ? user.name[0].toUpperCase() : user.email[0].toUpperCase()}
                    </div>
                  )}
                  <div className="text-left text-xs font-bold text-gray-800 max-w-[100px] truncate">
                    {user.name || user.email.split('@')[0]}
                  </div>
                  <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
                </button>

                {dropdownOpen && (
                  <div className="absolute right-0 top-full mt-2 w-56 bg-white rounded-2xl shadow-xl border border-gray-100 p-2 z-50">
                    <div className="px-3 py-2 border-b border-gray-100 mb-1">
                      <p className="text-xs font-bold text-gray-900 truncate">
                        {user.name || 'Bhumie User'}
                      </p>
                      <p className="text-[11px] text-gray-500 truncate">{user.email}</p>
                      <div className="flex items-center gap-1.5 mt-1">
                        <span className="inline-block text-[10px] font-bold px-2 py-0.5 rounded-md bg-blue-50 text-blue-600 uppercase">
                          {user.role === 'OWNER' ? 'Seller' : user.role === 'USER' ? 'Buyer' : 'Admin'}
                        </span>
                        {user.sellerVerified && (
                          <span className="inline-block text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-600">
                            ✓ Verified
                          </span>
                        )}
                      </div>
                    </div>

                    <Link
                      href="/profile"
                      onClick={() => setDropdownOpen(false)}
                      className="flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 rounded-xl"
                    >
                      <UserIcon className="w-4 h-4 text-blue-600" />
                      My Profile & Verification
                    </Link>

                    <Link
                      href="/profile"
                      onClick={() => setDropdownOpen(false)}
                      className="flex items-center gap-2.5 px-3 py-2 text-xs font-bold text-blue-600 hover:bg-blue-50 rounded-xl"
                    >
                      <Camera className="w-4 h-4 text-blue-600" />
                      Upload / Change Profile Photo
                    </Link>

                    <Link
                      href="/chat"
                      onClick={() => setDropdownOpen(false)}
                      className="flex items-center justify-between px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 rounded-xl"
                    >
                      <span className="flex items-center gap-2.5">
                        <MessageCircle className="w-4 h-4 text-blue-600" />
                        Messages & Chats
                      </span>
                      {chatUnreadCount > 0 && (
                        <span className="px-1.5 py-0.2 rounded-full bg-red-600 text-white text-[10px] font-bold">
                          {chatUnreadCount}
                        </span>
                      )}
                    </Link>

                    <Link
                      href="/deals"
                      onClick={() => setDropdownOpen(false)}
                      className="flex items-center gap-2.5 px-3 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-50 rounded-xl"
                    >
                      <Handshake className="w-4 h-4 text-emerald-600" />
                      My Visits &amp; Deals
                    </Link>

                    <Link
                      href="/my-properties"
                      onClick={() => setDropdownOpen(false)}
                      className="flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 rounded-xl"
                    >
                      <Building className="w-4 h-4 text-gray-500" />
                      My Listed Properties
                    </Link>

                    <Link
                      href="/post-property"
                      onClick={() => setDropdownOpen(false)}
                      className="flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 rounded-xl"
                    >
                      <PlusCircle className="w-4 h-4 text-gray-500" />
                      Add New Property
                    </Link>

                    {user.role === 'ADMIN' && (
                      <Link
                        href="/admin"
                        onClick={() => setDropdownOpen(false)}
                        className="flex items-center gap-2.5 px-3 py-2 text-xs font-bold text-blue-600 hover:bg-blue-50 rounded-xl"
                      >
                        <Shield className="w-4 h-4 text-blue-600" />
                        Admin Dashboard
                      </Link>
                    )}

                    <button
                      onClick={() => {
                        logout();
                        setDropdownOpen(false);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 rounded-xl mt-1 text-left cursor-pointer"
                    >
                      <LogOut className="w-4 h-4 text-red-500" />
                      Sign Out
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <button
                onClick={openAuthModal}
                className="px-4 py-2.5 rounded-xl border border-blue-600 text-blue-600 hover:bg-blue-50 text-xs font-bold transition-all cursor-pointer"
              >
                Login / Register
              </button>
            )}
          </div>

          {/* Mobile Action Buttons (Profile Avatar, Bell Notification, Post Property, Hamburger Menu) */}
          <div className="md:hidden flex items-center gap-2">
            {/* Mobile User Profile Avatar / Initial */}
            {user && (
              <Link
                href="/profile"
                className="w-9 h-9 rounded-full overflow-hidden border border-gray-200 flex items-center justify-center bg-blue-600 text-white font-black text-xs shrink-0 shadow-xs cursor-pointer hover:scale-105 transition-transform"
                title="My Profile"
              >
                {user.avatar ? (
                  <img src={user.avatar} alt={user.name || 'User'} className="w-full h-full object-cover" />
                ) : (
                  <span>{user.name ? user.name[0].toUpperCase() : user.email ? user.email[0].toUpperCase() : 'U'}</span>
                )}
              </Link>
            )}

            {/* Notification Bell (Mobile Header) */}
            <div ref={mobileNotifRef} className="relative">
              <button
                type="button"
                onClick={() => setNotificationsOpen(!notificationsOpen)}
                className="relative w-9 h-9 rounded-full bg-white hover:bg-gray-50 border border-gray-200 flex items-center justify-center text-blue-600 shadow-xs transition-all cursor-pointer"
                title="Notifications"
              >
                <Bell className={`w-4 h-4 ${unreadCount > 0 ? 'text-blue-600' : 'text-gray-500'}`} />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 px-1 min-w-[17px] h-[17px] rounded-full bg-red-600 text-white text-[9px] font-black flex items-center justify-center shadow-md animate-pulse">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </button>

              {/* Mobile Notification Popover */}
              {notificationsOpen && (
                <div className="fixed inset-x-4 top-20 bg-white rounded-3xl shadow-2xl border border-gray-100 p-0 z-50 overflow-hidden animate-in fade-in slide-in-from-top-2">
                  <div className="p-4 border-b border-gray-100 flex items-center justify-between bg-gray-50/70">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-lg bg-blue-100 text-blue-600 flex items-center justify-center">
                        <Bell className="w-4 h-4" />
                      </div>
                      <h4 className="font-black text-gray-900 text-xs">Notifications</h4>
                    </div>
                    <div className="flex items-center gap-2">
                      {notifUnreadCount > 0 && (
                        <button
                          type="button"
                          onClick={handleMarkAllRead}
                          className="text-[10px] font-bold text-blue-600 hover:underline cursor-pointer"
                        >
                          Mark all read
                        </button>
                      )}
                      {unreadCount > 0 ? (
                        <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 text-[10px] font-black">
                          {unreadCount} Unread
                        </span>
                      ) : (
                        <span className="text-[11px] font-semibold text-emerald-600">All caught up</span>
                      )}
                    </div>
                  </div>

                  {/* Enable System Push / Alerts Button */}
                  {notifPermission === 'default' && (
                    <div className="p-2.5 bg-blue-50/90 border-b border-blue-100 flex items-center justify-between text-xs">
                      <div className="flex items-center gap-1.5 text-blue-800 font-semibold text-[11px]">
                        <BellRing className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                        <span>Enable instant sound & push alerts</span>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          const granted = await notificationManager.requestPermission();
                          setNotifPermission(granted ? 'granted' : 'denied');
                        }}
                        className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white font-bold text-[10px] rounded-lg shadow-xs cursor-pointer"
                      >
                        Enable
                      </button>
                    </div>
                  )}

                  <div className="max-h-72 overflow-y-auto divide-y divide-gray-100">
                    {notificationsList.length > 0 && (
                      <div>
                        <div className="px-3.5 py-1.5 bg-gray-50/80 text-[10px] font-black uppercase tracking-wider text-gray-500">
                          Booking &amp; Deal Updates
                        </div>
                        <div className="divide-y divide-gray-100">
                          {notificationsList.map((notif) => {
                            const isBooked = notif.type === 'BOOKING_CONFIRMED' || notif.type === 'DEAL_VERIFIED';
                            const isDeclined = notif.type === 'BOOKING_DECLINED' || notif.type === 'REQUEST_DECLINED';
                            return (
                              <div
                                key={notif.id}
                                onClick={() => handleOpenNotification(notif)}
                                className={`p-3 cursor-pointer flex items-start gap-2.5 transition-colors ${
                                  !notif.isRead
                                    ? isBooked
                                      ? 'bg-emerald-50/70'
                                      : 'bg-blue-50/50'
                                    : 'hover:bg-gray-50'
                                }`}
                              >
                                <div
                                  className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                                    isBooked
                                      ? 'bg-emerald-600 text-white'
                                      : isDeclined
                                      ? 'bg-red-100 text-red-600'
                                      : 'bg-blue-100 text-blue-700'
                                  }`}
                                >
                                  {isBooked ? (
                                    <CheckCircle2 className="w-4 h-4" />
                                  ) : (
                                    <Handshake className="w-4 h-4" />
                                  )}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center justify-between gap-1">
                                    <p className="text-xs font-black text-gray-900 truncate flex items-center gap-1.5">
                                      <span>{notif.title}</span>
                                      {!notif.isRead && (
                                        <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" />
                                      )}
                                    </p>
                                    <span className="text-[10px] text-gray-400 shrink-0">
                                      {new Date(notif.createdAt).toLocaleTimeString([], {
                                        hour: '2-digit',
                                        minute: '2-digit',
                                      })}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-gray-600 leading-snug mt-0.5">
                                    {notif.message}
                                  </p>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {unreadList.length > 0 && (
                      <div>
                        <div className="px-3.5 py-1.5 bg-gray-50/80 text-[10px] font-black uppercase tracking-wider text-gray-500">
                          Unread Chat Messages
                        </div>
                        <div className="divide-y divide-gray-100">
                          {unreadList.map((item) => (
                            <div
                              key={item.id}
                              onClick={() => handleOpenConversation(item.id)}
                              className="p-3 hover:bg-blue-50/60 transition-colors cursor-pointer flex items-start gap-3"
                            >
                              <div className="relative shrink-0">
                                {item.propertyImage ? (
                                  <img
                                    src={item.propertyImage}
                                    alt=""
                                    className="w-10 h-10 rounded-xl object-cover border border-gray-200"
                                  />
                                ) : (
                                  <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-600 font-bold flex items-center justify-center text-xs">
                                    {item.otherUserName ? item.otherUserName[0] : 'U'}
                                  </div>
                                )}
                                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-600 text-white text-[9px] font-black flex items-center justify-center">
                                  {item.unreadCount}
                                </span>
                              </div>

                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between gap-1">
                                  <p className="text-xs font-black text-gray-900 truncate">
                                    {item.otherUserName}
                                  </p>
                                  <span className="text-[10px] text-gray-400 shrink-0">
                                    {new Date(item.lastMessageAt).toLocaleTimeString([], {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}
                                  </span>
                                </div>
                                <p className="text-[11px] text-gray-500 truncate">{item.propertyTitle}</p>
                                <p className="text-xs text-blue-700 font-semibold truncate mt-0.5">
                                  "{item.lastMessage}"
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {notificationsList.length === 0 && unreadList.length === 0 && (
                      <div className="p-6 text-center">
                        <BellOff className="w-7 h-7 text-gray-300 mx-auto mb-1.5" />
                        <p className="text-xs font-bold text-gray-800">No new notifications</p>
                        <p className="text-[11px] text-gray-400 mt-0.5">You are all caught up!</p>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 divide-x divide-gray-200 bg-gray-50 border-t border-gray-100">
                    <Link
                      href="/deals"
                      onClick={() => setNotificationsOpen(false)}
                      className="p-3 hover:bg-emerald-50 text-center text-xs font-bold text-emerald-700 transition-colors"
                    >
                      Deals &amp; Bookings →
                    </Link>
                    <Link
                      href="/chat"
                      onClick={() => setNotificationsOpen(false)}
                      className="p-3 hover:bg-blue-50 text-center text-xs font-bold text-blue-600 transition-colors"
                    >
                      Messages →
                    </Link>
                  </div>
                </div>
              )}
            </div>

            <Link
              href="/post-property"
              className="p-2 rounded-xl bg-blue-600 text-white text-xs font-bold shadow-md shadow-blue-500/20"
              title="Post Property"
            >
              <PlusCircle className="w-5 h-5" />
            </Link>

            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="p-2 rounded-xl text-gray-600 hover:bg-gray-100"
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Menu */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-gray-100 py-4 space-y-3">
            <div className="flex flex-col gap-2">
              <Link
                href="/properties"
                onClick={() => setMobileMenuOpen(false)}
                className="px-3 py-2 rounded-xl text-sm font-bold text-gray-700 hover:bg-gray-50"
              >
                Browse Properties
              </Link>
              <Link
                href="/properties?purpose=RENT"
                onClick={() => setMobileMenuOpen(false)}
                className="px-3 py-2 rounded-xl text-sm font-bold text-gray-700 hover:bg-gray-50"
              >
                Flats for Rent
              </Link>
              <Link
                href="/properties?category=WORKSPACE"
                onClick={() => setMobileMenuOpen(false)}
                className="px-3 py-2 rounded-xl text-sm font-bold text-indigo-700 hover:bg-indigo-50"
              >
                Workspaces & Offices
              </Link>
              <Link
                href="/properties?purpose=SALE"
                onClick={() => setMobileMenuOpen(false)}
                className="px-3 py-2 rounded-xl text-sm font-bold text-gray-700 hover:bg-gray-50"
              >
                Properties for Sale
              </Link>
              <Link
                href="/chat"
                onClick={() => setMobileMenuOpen(false)}
                className="px-3 py-2 rounded-xl text-sm font-bold text-gray-700 hover:bg-gray-50 flex items-center justify-between"
              >
                <span className="flex items-center gap-2">
                  <MessageCircle className="w-4 h-4 text-blue-600" />
                  Messages & Chats
                </span>
                {chatUnreadCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-red-600 text-white text-xs font-black">
                    {chatUnreadCount} new
                  </span>
                )}
              </Link>
              {user?.role === 'ADMIN' && (
                <Link
                  href="/admin"
                  onClick={() => setMobileMenuOpen(false)}
                  className="px-3 py-2 rounded-xl text-sm font-bold text-gray-700 hover:bg-gray-50 flex items-center gap-2"
                >
                  <Shield className="w-4 h-4 text-blue-600" />
                  Admin Portal
                </Link>
              )}
            </div>

            <div className="pt-3 border-t border-gray-100">
              {user ? (
                <div className="space-y-3">
                  {/* User Profile Card with Avatar or Capital Initial Letter */}
                  <div className="p-3 bg-gray-50 rounded-2xl flex items-center gap-3 border border-gray-200/80">
                    <div className="w-12 h-12 rounded-full overflow-hidden bg-blue-600 text-white font-black text-base flex items-center justify-center shrink-0 border-2 border-white shadow-xs">
                      {user.avatar ? (
                        <img src={user.avatar} alt={user.name || 'User'} className="w-full h-full object-cover" />
                      ) : (
                        <span>{user.name ? user.name[0].toUpperCase() : user.email ? user.email[0].toUpperCase() : 'U'}</span>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="text-xs font-black text-gray-900 truncate">
                        {user.name || user.email.split('@')[0]}
                      </h4>
                      <p className="text-[11px] text-gray-500 truncate">{user.email}</p>
                      <Link
                        href="/profile"
                        onClick={() => setMobileMenuOpen(false)}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:underline mt-0.5"
                      >
                        <Camera className="w-3 h-3" />
                        <span>Upload Profile Photo</span>
                      </Link>
                    </div>
                  </div>

                  <Link
                    href="/profile"
                    onClick={() => setMobileMenuOpen(false)}
                    className="block px-3 py-2 rounded-xl text-sm font-bold text-gray-700 hover:bg-gray-50"
                  >
                    My Profile & Verification
                  </Link>
                  <Link
                    href="/deals"
                    onClick={() => setMobileMenuOpen(false)}
                    className="block px-3 py-2 rounded-xl text-sm font-bold text-emerald-700 hover:bg-emerald-50"
                  >
                    My Visits &amp; Deals
                  </Link>
                  <Link
                    href="/my-properties"
                    onClick={() => setMobileMenuOpen(false)}
                    className="block px-3 py-2 rounded-xl text-sm font-bold text-blue-600 hover:bg-blue-50"
                  >
                    My Listed Properties
                  </Link>
                  <button
                    onClick={() => {
                      logout();
                      setMobileMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl text-sm font-bold text-red-600 hover:bg-red-50 cursor-pointer"
                  >
                    Sign Out
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => {
                    setMobileMenuOpen(false);
                    openAuthModal();
                  }}
                  className="w-full py-3 rounded-xl bg-blue-600 text-white text-sm font-bold text-center"
                >
                  Login with OTP
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
