import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';
import { computeDealOutcome, generateLeadId, DealConfirmationValue } from '@/lib/connections';

export const dynamic = 'force-dynamic';

const INCLUDE_SPEC = {
  property: {
    select: {
      id: true,
      title: true,
      propertyType: true,
      purpose: true,
      status: true,
      priceDisplay: true,
      locality: true,
      city: true,
      images: true,
      ownerPhone: true,
    },
  },
  buyer: { select: { id: true, name: true, email: true, phone: true, avatar: true } },
  owner: { select: { id: true, name: true, email: true, phone: true, avatar: true } },
};

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthUser(req);
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;
    const connection = await prisma.propertyConnection.findUnique({
      where: { id },
      include: INCLUDE_SPEC,
    });

    if (!connection) {
      return NextResponse.json({ success: false, message: 'Connection not found.' }, { status: 404 });
    }

    if (
      connection.buyerId !== user.id &&
      connection.ownerId !== user.id &&
      user.role !== 'ADMIN'
    ) {
      return NextResponse.json({ success: false, message: 'Forbidden.' }, { status: 403 });
    }

    return NextResponse.json({ success: true, connection });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error?.message || 'Error loading connection.' },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/connections/[id]
 * Handles Steps 3, 4, and 5 (Dual Confirmation System + automatic Sold/Rented transition):
 *  - action: 'ACCEPT'         (Seller only -> generates Unique Lead ID)
 *  - action: 'DECLINE'        (Seller only)
 *  - action: 'UPDATE_STAGE'   (Buyer or Seller -> VISIT_COMPLETED, NEGOTIATING, PRICE_AGREED, note)
 *  - action: 'RESCHEDULE'     (Buyer or Seller -> update visitDate / visitTimeSlot)
 *  - action: 'CONFIRM_DEAL'   (Buyer or Seller -> YES / NO dual confirmation!)
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthUser(req);
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;
    const existing = await prisma.propertyConnection.findUnique({
      where: { id },
      include: { property: { select: { id: true, purpose: true, title: true, status: true } } },
    });

    if (!existing) {
      return NextResponse.json({ success: false, message: 'Connection not found.' }, { status: 404 });
    }

    const isBuyer = existing.buyerId === user.id;
    const isSeller = existing.ownerId === user.id;
    const isAdmin = user.role === 'ADMIN';

    if (!isBuyer && !isSeller && !isAdmin) {
      return NextResponse.json({ success: false, message: 'Forbidden.' }, { status: 403 });
    }

    const body = await req.json();
    const { action, note, negotiationStatus, visitDate, visitTimeSlot, confirmation } = body;

    // Step 3: Seller Accepts -> Generate Unique Lead ID
    if (action === 'ACCEPT') {
      if (!isSeller && !isAdmin) {
        return NextResponse.json(
          { success: false, message: 'Only the property owner can accept this request.' },
          { status: 403 }
        );
      }

      const leadId = existing.leadId || generateLeadId();
      const updated = await prisma.propertyConnection.update({
        where: { id },
        data: {
          leadId,
          stage: 'ACCEPTED',
          acceptedAt: existing.acceptedAt || new Date(),
          negotiationStatus: existing.negotiationStatus || 'VISIT_SCHEDULED',
          sellerNote: note !== undefined ? note?.trim() || null : existing.sellerNote,
        },
        include: INCLUDE_SPEC,
      });

      return NextResponse.json({
        success: true,
        message: `Request accepted! Unique Lead ID generated: ${leadId}`,
        connection: updated,
      });
    }

    if (action === 'DECLINE') {
      if (!isSeller && !isAdmin) {
        return NextResponse.json(
          { success: false, message: 'Only the property owner can decline this request.' },
          { status: 403 }
        );
      }

      const updated = await prisma.propertyConnection.update({
        where: { id },
        data: {
          stage: 'DECLINED',
          sellerNote: note !== undefined ? note?.trim() || null : existing.sellerNote,
        },
        include: INCLUDE_SPEC,
      });

      return NextResponse.json({
        success: true,
        message: 'Connection request declined.',
        connection: updated,
      });
    }

    // Step 4: Reschedule Visit Date/Time
    if (action === 'RESCHEDULE') {
      const updated = await prisma.propertyConnection.update({
        where: { id },
        data: {
          visitDate: visitDate !== undefined ? visitDate : existing.visitDate,
          visitTimeSlot: visitTimeSlot !== undefined ? visitTimeSlot : existing.visitTimeSlot,
          ...(isBuyer && note !== undefined ? { buyerNote: note?.trim() || null } : {}),
          ...(isSeller && note !== undefined ? { sellerNote: note?.trim() || null } : {}),
        },
        include: INCLUDE_SPEC,
      });

      return NextResponse.json({
        success: true,
        message: 'Visit schedule updated!',
        connection: updated,
      });
    }

    // Step 4: Update Visit & Negotiation status
    if (action === 'UPDATE_STAGE') {
      const allowedStatuses = new Set([
        'VISIT_SCHEDULED',
        'VISIT_COMPLETED',
        'NEGOTIATING',
        'PRICE_AGREED',
      ]);
      const nextNegStatus =
        negotiationStatus && allowedStatuses.has(negotiationStatus)
          ? negotiationStatus
          : existing.negotiationStatus || 'NEGOTIATING';

      const updated = await prisma.propertyConnection.update({
        where: { id },
        data: {
          stage: existing.stage === 'CLOSED' ? 'CLOSED' : 'VISIT_NEGOTIATION',
          negotiationStatus: nextNegStatus,
          visitCompletedAt:
            nextNegStatus === 'VISIT_COMPLETED' || nextNegStatus === 'NEGOTIATING' || nextNegStatus === 'PRICE_AGREED'
              ? existing.visitCompletedAt || new Date()
              : existing.visitCompletedAt,
          ...(isBuyer && note !== undefined ? { buyerNote: note?.trim() || null } : {}),
          ...(isSeller && note !== undefined ? { sellerNote: note?.trim() || null } : {}),
        },
        include: INCLUDE_SPEC,
      });

      return NextResponse.json({
        success: true,
        message: 'Progress updated successfully!',
        connection: updated,
      });
    }

    // Step 5: Dual Confirmation System
    if (action === 'CONFIRM_DEAL') {
      if (confirmation !== 'YES' && confirmation !== 'NO') {
        return NextResponse.json(
          { success: false, message: 'Confirmation must be YES or NO.' },
          { status: 400 }
        );
      }

      const nextSellerConfirm: DealConfirmationValue = isSeller
        ? confirmation
        : (existing.sellerConfirmation as DealConfirmationValue);
      const nextBuyerConfirm: DealConfirmationValue = isBuyer
        ? confirmation
        : (existing.buyerConfirmation as DealConfirmationValue);

      const { outcome, shouldCloseStage, shouldMarkUnavailable } = computeDealOutcome(
        nextSellerConfirm,
        nextBuyerConfirm
      );

      const result = await prisma.$transaction(async (tx) => {
        const updatedConnection = await tx.propertyConnection.update({
          where: { id },
          data: {
            sellerConfirmation: nextSellerConfirm,
            buyerConfirmation: nextBuyerConfirm,
            sellerConfirmedAt: isSeller ? new Date() : existing.sellerConfirmedAt,
            buyerConfirmedAt: isBuyer ? new Date() : existing.buyerConfirmedAt,
            dealOutcome: outcome,
            stage: shouldCloseStage ? 'CLOSED' : 'VISIT_NEGOTIATION',
            dealNotes: note !== undefined ? note?.trim() || existing.dealNotes : existing.dealNotes,
          },
          include: INCLUDE_SPEC,
        });

        let propertyUpdatedStatus: string | null = null;
        if (shouldMarkUnavailable) {
          const targetStatus = existing.property.purpose === 'SALE' ? 'SOLD' : 'RENTED';
          await tx.property.update({
            where: { id: existing.propertyId },
            data: { status: targetStatus },
          });
          propertyUpdatedStatus = targetStatus;
          updatedConnection.property.status = targetStatus as any;
        }

        return { updatedConnection, propertyUpdatedStatus };
      });

      let friendlyMessage = 'Confirmation saved! Waiting for the other party to confirm.';
      if (outcome === 'DEAL_VERIFIED') {
        friendlyMessage = `Deal Verified! Both parties confirmed — property is now marked ${result.propertyUpdatedStatus} (unavailable).`;
      } else if (outcome === 'UNDER_VERIFICATION') {
        friendlyMessage = 'Responses differ — deal is now Under Verification for Admin review.';
      } else if (outcome === 'DEAL_UNSUCCESSFUL') {
        friendlyMessage = 'Both parties confirmed no deal — marked unsuccessful. Property remains available.';
      }

      return NextResponse.json({
        success: true,
        message: friendlyMessage,
        connection: result.updatedConnection,
        propertyStatusChangedTo: result.propertyUpdatedStatus,
      });
    }

    return NextResponse.json({ success: false, message: 'Unsupported action.' }, { status: 400 });
  } catch (error: any) {
    console.error('PATCH /api/connections/[id] error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Error updating connection.' },
      { status: 500 }
    );
  }
}
