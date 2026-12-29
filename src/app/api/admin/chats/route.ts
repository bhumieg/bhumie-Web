import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/**
 * Admin-only endpoint to list all buyer-seller chat conversations.
 */
export async function GET(req: NextRequest) {
  try {
    const user = await getAuthUser(req);
    if (!user || user.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, message: 'Forbidden. Admin access required.' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const search = (searchParams.get('search') || '').trim();

    const where: any = {};
    if (search) {
      where.OR = [
        { lastMessage: { contains: search, mode: 'insensitive' } },
        { property: { title: { contains: search, mode: 'insensitive' } } },
        { property: { locality: { contains: search, mode: 'insensitive' } } },
        { property: { city: { contains: search, mode: 'insensitive' } } },
        { buyer: { name: { contains: search, mode: 'insensitive' } } },
        { buyer: { email: { contains: search, mode: 'insensitive' } } },
        { owner: { name: { contains: search, mode: 'insensitive' } } },
        { owner: { email: { contains: search, mode: 'insensitive' } } },
      ];
    }

    const conversations = await prisma.conversation.findMany({
      where,
      orderBy: { lastMessageAt: 'desc' },
      take: 100,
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
          },
        },
        buyer: {
          select: { id: true, name: true, email: true, phone: true, avatar: true },
        },
        owner: {
          select: { id: true, name: true, email: true, phone: true, avatar: true },
        },
        _count: {
          select: { messages: true },
        },
        messages: {
          where: { isRead: false },
          select: { id: true },
        },
      },
    });

    const formatted = conversations.map((c) => ({
      id: c.id,
      propertyId: c.propertyId,
      property: {
        ...c.property,
        thumbnail: c.property.images?.[0] || null,
      },
      buyer: c.buyer,
      owner: c.owner,
      lastMessage: c.lastMessage,
      lastMessageAt: c.lastMessageAt,
      createdAt: c.createdAt,
      totalMessages: c._count.messages,
      unreadMessages: c.messages.length,
    }));

    return NextResponse.json({
      success: true,
      total: formatted.length,
      conversations: formatted,
    });
  } catch (error: any) {
    console.error('admin chats list error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Error fetching chat communications.' },
      { status: 500 }
    );
  }
}
