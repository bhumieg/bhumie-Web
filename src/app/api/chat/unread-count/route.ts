import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const user = await getAuthUser(req);
    if (!user) {
      return NextResponse.json({
        success: true,
        unreadCount: 0,
        chatUnreadCount: 0,
        notifUnreadCount: 0,
        notifications: [],
        recentUnread: [],
      });
    }

    // Fetch unread chats + persistent app notifications (booking requests, booking confirmed, etc.) in parallel
    const [conversations, totalUnreadMessages, notifUnreadCount, notifications] = await Promise.all([
      prisma.conversation.findMany({
        where: {
          OR: [{ buyerId: user.id }, { ownerId: user.id }],
          messages: {
            some: {
              isRead: false,
              senderId: { not: user.id },
            },
          },
        },
        include: {
          property: {
            select: {
              id: true,
              title: true,
              images: true,
              locality: true,
              city: true,
            },
          },
          buyer: {
            select: { id: true, name: true, email: true, avatar: true },
          },
          owner: {
            select: { id: true, name: true, email: true, avatar: true },
          },
          _count: {
            select: {
              messages: {
                where: {
                  isRead: false,
                  senderId: { not: user.id },
                },
              },
            },
          },
        },
        orderBy: {
          lastMessageAt: 'desc',
        },
        take: 6,
      }),
      prisma.chatMessage.count({
        where: {
          senderId: { not: user.id },
          isRead: false,
          conversation: {
            OR: [{ buyerId: user.id }, { ownerId: user.id }],
          },
        },
      }),
      prisma.notification.count({
        where: { userId: user.id, isRead: false },
      }),
      prisma.notification.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: 'desc' },
        take: 8,
      }),
    ]);

    const recentUnread = conversations.map((c) => {
      const isOwner = c.ownerId === user.id;
      const otherUser = isOwner ? c.buyer : c.owner;
      return {
        id: c.id,
        propertyId: c.propertyId,
        propertyTitle: c.property?.title || 'Property Inquiry',
        propertyImage: c.property?.images?.[0] || null,
        otherUserName: otherUser?.name || otherUser?.email.split('@')[0] || 'User',
        otherUserAvatar: otherUser?.avatar || null,
        lastMessage: c.lastMessage || 'New message',
        lastMessageAt: c.lastMessageAt,
        unreadCount: c._count.messages,
      };
    });

    return NextResponse.json({
      success: true,
      unreadCount: totalUnreadMessages + notifUnreadCount,
      chatUnreadCount: totalUnreadMessages,
      notifUnreadCount,
      unreadConversationsCount: conversations.length,
      notifications,
      recentUnread,
    });
  } catch (error: any) {
    console.error('Error fetching unread count:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Server error', unreadCount: 0, recentUnread: [] },
      { status: 500 }
    );
  }
}

