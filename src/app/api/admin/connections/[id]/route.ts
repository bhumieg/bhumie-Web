import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/**
 * Admin endpoint to resolve Under Verification disputes or override deal outcomes.
 */
export async function PATCH(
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
    const body = await req.json();
    const { dealOutcome, adminResolutionNote } = body;

    const allowedOutcomes = new Set([
      'DEAL_VERIFIED',
      'DEAL_UNSUCCESSFUL',
      'UNDER_VERIFICATION',
      'IN_PROGRESS',
    ]);

    if (!allowedOutcomes.has(dealOutcome)) {
      return NextResponse.json(
        { success: false, message: 'Invalid deal outcome.' },
        { status: 400 }
      );
    }

    const existing = await prisma.propertyConnection.findUnique({
      where: { id },
      include: { property: { select: { id: true, purpose: true } } },
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, message: 'Connection not found.' },
        { status: 404 }
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const conn = await tx.propertyConnection.update({
        where: { id },
        data: {
          dealOutcome,
          stage:
            dealOutcome === 'DEAL_VERIFIED' || dealOutcome === 'DEAL_UNSUCCESSFUL'
              ? 'CLOSED'
              : 'VISIT_NEGOTIATION',
          adminResolutionNote: adminResolutionNote?.trim() || null,
        },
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

      if (dealOutcome === 'DEAL_VERIFIED') {
        const nextStatus = existing.property.purpose === 'SALE' ? 'SOLD' : 'RENTED';
        await tx.property.update({
          where: { id: existing.propertyId },
          data: { status: nextStatus },
        });
        conn.property.status = nextStatus as any;
      }

      return conn;
    });

    return NextResponse.json({
      success: true,
      message: `Deal status resolved as ${dealOutcome}.`,
      connection: updated,
    });
  } catch (error: any) {
    console.error('PATCH /api/admin/connections/[id] error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Error resolving deal.' },
      { status: 500 }
    );
  }
}
