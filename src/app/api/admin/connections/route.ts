import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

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
    const outcome = (searchParams.get('outcome') || 'ALL').toUpperCase();
    const search = (searchParams.get('search') || '').trim();

    const where: any = {};
    if (outcome !== 'ALL') {
      where.dealOutcome = outcome;
    }
    if (search) {
      where.OR = [
        { leadId: { contains: search, mode: 'insensitive' } },
        { bookingReference: { contains: search, mode: 'insensitive' } },
        { property: { title: { contains: search, mode: 'insensitive' } } },
        { property: { locality: { contains: search, mode: 'insensitive' } } },
        { buyer: { name: { contains: search, mode: 'insensitive' } } },
        { buyer: { email: { contains: search, mode: 'insensitive' } } },
        { owner: { name: { contains: search, mode: 'insensitive' } } },
        { owner: { email: { contains: search, mode: 'insensitive' } } },
      ];
    }

    const connections = await prisma.propertyConnection.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      take: 150,
      include: {
        property: {
          select: {
            id: true,
            title: true,
            purpose: true,
            status: true,
            priceDisplay: true,
            locality: true,
            city: true,
            images: true,
          },
        },
        buyer: { select: { id: true, name: true, email: true, phone: true } },
        owner: { select: { id: true, name: true, email: true, phone: true } },
      },
    });

    return NextResponse.json({
      success: true,
      total: connections.length,
      connections,
    });
  } catch (error: any) {
    console.error('GET /api/admin/connections error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Error fetching connections.' },
      { status: 500 }
    );
  }
}
