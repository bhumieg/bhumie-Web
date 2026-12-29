import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/**
 * Admin-only read-only endpoint to inspect full message history between buyer and seller.
 * IMPORTANT: Does NOT mutate `isRead` flags so participant unread badges stay accurate.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthUser(req);
    if (!user || user.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, message: 'Forbidden. Admin access required.' },
        { status: 403 }
      );
    }

    const { id } = await params;

    const conversation = await prisma.conversation.findUnique({
      where: { id },
      include: {
        property: {
          select: {
            id: true,
            title: true,
            priceDisplay: true,
            locality: true,
            city: true,
            propertyType: true,
            purpose: true,
            images: true,
            ownerPhone: true,
          },
        },
        buyer: {
          select: { id: true, name: true, email: true, phone: true, avatar: true },
        },
        owner: {
          select: { id: true, name: true, email: true, phone: true, avatar: true },
        },
        messages: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            senderId: true,
            text: true,
            isRead: true,
            createdAt: true,
          },
        },
      },
    });

    if (!conversation) {
      return NextResponse.json(
        { success: false, message: 'Conversation not found.' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      conversation: {
        id: conversation.id,
        property: {
          ...conversation.property,
          thumbnail: conversation.property.images?.[0] || null,
        },
        buyer: conversation.buyer,
        owner: conversation.owner,
        createdAt: conversation.createdAt,
        lastMessageAt: conversation.lastMessageAt,
        messages: conversation.messages.map((m) => {
          const isOwnerSender = m.senderId === conversation.ownerId;
          const sender = isOwnerSender ? conversation.owner : conversation.buyer;
          return {
            id: m.id,
            senderId: m.senderId,
            senderRole: isOwnerSender ? 'SELLER' : 'BUYER',
            senderName: sender.name || sender.email.split('@')[0],
            senderEmail: sender.email,
            text: m.text,
            isRead: m.isRead,
            createdAt: m.createdAt,
          };
        }),
      },
    });
  } catch (error: any) {
    console.error('admin chat detail error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Error fetching conversation messages.' },
      { status: 500 }
    );
  }
}
