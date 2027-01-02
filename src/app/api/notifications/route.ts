import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/**
 * GET /api/notifications — returns recent in-app notifications for current user.
 */
export async function GET(req: NextRequest) {
  try {
    const user = await getAuthUser(req);
    if (!user) {
      return NextResponse.json({
        success: true,
        unreadCount: 0,
        notifications: [],
      });
    }

    const [unreadCount, notifications] = await Promise.all([
      prisma.notification.count({
        where: { userId: user.id, isRead: false },
      }),
      prisma.notification.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: 'desc' },
        take: 15,
      }),
    ]);

    return NextResponse.json({
      success: true,
      unreadCount,
      notifications,
    });
  } catch (error: any) {
    console.error('GET /api/notifications error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Error loading notifications.' },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/notifications — marks a single notification (`{ id }`) or all (`{ markAll: true }`) as read.
 */
export async function PATCH(req: NextRequest) {
  try {
    const user = await getAuthUser(req);
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    if (body.markAll) {
      await prisma.notification.updateMany({
        where: { userId: user.id, isRead: false },
        data: { isRead: true },
      });
      return NextResponse.json({ success: true, unreadCount: 0 });
    }

    if (body.id) {
      await prisma.notification.updateMany({
        where: { id: body.id, userId: user.id },
        data: { isRead: true },
      });
      const unreadCount = await prisma.notification.count({
        where: { userId: user.id, isRead: false },
      });
      return NextResponse.json({ success: true, unreadCount });
    }

    return NextResponse.json({ success: false, message: 'Specify id or markAll.' }, { status: 400 });
  } catch (error: any) {
    console.error('PATCH /api/notifications error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Error updating notification.' },
      { status: 500 }
    );
  }
}
