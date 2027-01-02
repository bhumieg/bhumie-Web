import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';
import {
  computeDealOutcome,
  generateLeadId,
  generateBookingReference,
  DealConfirmationValue,
} from '@/lib/connections';
import { sendBookingNotificationEmail } from '@/lib/brevo';

async function syncChatNotification(
  propertyId: string,
  buyerId: string,
  ownerId: string,
  senderId: string,
  preview: string,
  text: string
) {
  try {
    const convo = await prisma.conversation.upsert({
      where: {
        propertyId_buyerId: { propertyId, buyerId },
      },
      create: {
        propertyId,
        buyerId,
        ownerId,
        lastMessage: preview,
        lastMessageAt: new Date(),
      },
      update: {
        lastMessage: preview,
        lastMessageAt: new Date(),
      },
    });
    await prisma.chatMessage.create({
      data: {
        conversationId: convo.id,
        senderId,
        text,
        isRead: false,
      },
    });
  } catch {
    // Non-blocking chat sync
  }
}

async function createAppNotification(data: {
  userId: string;
  type: string;
  title: string;
  message: string;
  link: string;
}) {
  try {
    await prisma.notification.create({ data });
  } catch {
    // Non-blocking notification insert
  }
}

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
 * Handles Steps 3, 4, 5, and Booking Request / Confirmation flow:
 *  - action: 'ACCEPT'          (Seller only -> generates Unique Lead ID)
 *  - action: 'DECLINE'         (Seller only)
 *  - action: 'REQUEST_BOOKING' (Buyer only -> sends booking request to owner)
 *  - action: 'CONFIRM_BOOKING' (Seller only -> marks BOOKED + sends notification to buyer)
 *  - action: 'DECLINE_BOOKING' (Seller only -> marks booking DECLINED + notifies buyer)
 *  - action: 'UPDATE_STAGE'    (Buyer or Seller -> VISIT_COMPLETED, NEGOTIATING, PRICE_AGREED, note)
 *  - action: 'RESCHEDULE'      (Buyer or Seller -> update visitDate / visitTimeSlot)
 *  - action: 'CONFIRM_DEAL'    (Buyer or Seller -> YES / NO dual confirmation!)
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
      include: {
        property: {
          select: { id: true, purpose: true, title: true, status: true, priceDisplay: true },
        },
        buyer: { select: { id: true, name: true, email: true } },
        owner: { select: { id: true, name: true, email: true } },
      },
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

      await createAppNotification({
        userId: existing.buyerId,
        type: 'LEAD_ACCEPTED',
        title: 'Visit Request Accepted',
        message: `Your request for "${existing.property.title}" was accepted. Lead ID: ${leadId}.`,
        link: '/deals?tab=buyer',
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

      await createAppNotification({
        userId: existing.buyerId,
        type: 'REQUEST_DECLINED',
        title: 'Visit Request Declined',
        message: `Your visit request for "${existing.property.title}" was declined by the owner.`,
        link: '/deals?tab=buyer',
      });

      return NextResponse.json({
        success: true,
        message: 'Connection request declined.',
        connection: updated,
      });
    }

    // Booking Flow Step 1: Buyer sends booking request to Seller/Owner
    if (action === 'REQUEST_BOOKING') {
      if (!isBuyer && !isAdmin) {
        return NextResponse.json(
          { success: false, message: 'Only the buyer can send a booking request.' },
          { status: 403 }
        );
      }

      if (existing.property.status === 'SOLD' || existing.property.status === 'RENTED') {
        return NextResponse.json(
          {
            success: false,
            message: `This property is currently marked ${existing.property.status} and is unavailable.`,
          },
          { status: 400 }
        );
      }

      if (existing.bookingStatus === 'BOOKED') {
        return NextResponse.json(
          { success: false, message: 'This booking is already confirmed.' },
          { status: 400 }
        );
      }

      const updated = await prisma.propertyConnection.update({
        where: { id },
        data: {
          bookingStatus: 'PENDING',
          bookingRequestedAt: new Date(),
          bookingNote: note !== undefined ? note?.trim() || null : existing.bookingNote,
          ...(existing.stage === 'DECLINED' ? { stage: 'REQUESTED' } : {}),
        },
        include: INCLUDE_SPEC,
      });

      const buyerName = existing.buyer?.name || existing.buyer?.email?.split('@')[0] || 'A buyer';
      await createAppNotification({
        userId: existing.ownerId,
        type: 'BOOKING_REQUEST',
        title: 'New Booking Request!',
        message: `${buyerName} requested to book "${existing.property.title}". Open Incoming Leads to confirm.`,
        link: '/deals?tab=seller',
      });

      await syncChatNotification(
        existing.propertyId,
        existing.buyerId,
        existing.ownerId,
        user.id,
        `Booking Request for "${existing.property.title}"`,
        [
          `Hi! I have sent a Booking Request for "${existing.property.title}". Please confirm my booking.`,
          note?.trim() ? `Note: ${note.trim()}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      );

      if (existing.owner?.email) {
        sendBookingNotificationEmail({
          toEmail: existing.owner.email,
          toName: existing.owner.name || 'Owner',
          subject: `New Booking Request: ${existing.property.title}`,
          badgeText: 'Booking Request',
          heading: 'New Booking Request Received',
          message: `${buyerName} has sent a booking request for "${existing.property.title}" (${existing.property.priceDisplay}). Confirm it from Incoming Leads to mark it BOOKED.`,
          reference: existing.leadId || null,
          ctaLabel: 'Confirm or Decline Booking',
          ctaPath: '/deals?tab=seller',
        }).catch(() => {});
      }

      return NextResponse.json({
        success: true,
        message: 'Booking request sent to owner! You will be notified once confirmed.',
        connection: updated,
      });
    }

    // Booking Flow Step 2: Seller/Owner confirms booking -> status becomes BOOKED & buyer gets notified
    if (action === 'CONFIRM_BOOKING') {
      if (!isSeller && !isAdmin) {
        return NextResponse.json(
          { success: false, message: 'Only the property owner can confirm this booking.' },
          { status: 403 }
        );
      }

      if (existing.property.status === 'SOLD' || existing.property.status === 'RENTED') {
        return NextResponse.json(
          {
            success: false,
            message: `This property is currently marked ${existing.property.status} and cannot accept new bookings.`,
          },
          { status: 400 }
        );
      }

      const leadId = existing.leadId || generateLeadId();
      const bookingReference = existing.bookingReference || generateBookingReference();
      const nextStage =
        existing.stage === 'REQUESTED' || existing.stage === 'DECLINED'
          ? 'ACCEPTED'
          : existing.stage;

      const updated = await prisma.propertyConnection.update({
        where: { id },
        data: {
          leadId,
          bookingReference,
          bookingStatus: 'BOOKED',
          bookingConfirmedAt: existing.bookingConfirmedAt || new Date(),
          stage: nextStage,
          acceptedAt: existing.acceptedAt || new Date(),
          negotiationStatus: existing.negotiationStatus || 'VISIT_SCHEDULED',
          sellerNote: note !== undefined ? note?.trim() || null : existing.sellerNote,
        },
        include: INCLUDE_SPEC,
      });

      await createAppNotification({
        userId: existing.buyerId,
        type: 'BOOKING_CONFIRMED',
        title: 'Booking Confirmed!',
        message: `Your booking for "${existing.property.title}" is confirmed (Ref: ${bookingReference}). Status: BOOKED.`,
        link: '/deals?tab=buyer',
      });

      await syncChatNotification(
        existing.propertyId,
        existing.buyerId,
        existing.ownerId,
        user.id,
        `Booking Confirmed (BOOKED) • Ref: ${bookingReference}`,
        `Good news! Your booking for "${existing.property.title}" has been CONFIRMED by the owner.\nStatus: BOOKED\nBooking Reference: ${bookingReference}${note?.trim() ? `\nOwner Note: ${note.trim()}` : ''}`
      );

      if (existing.buyer?.email) {
        sendBookingNotificationEmail({
          toEmail: existing.buyer.email,
          toName: existing.buyer.name || 'Buyer',
          subject: `Booking Confirmed: ${existing.property.title} (${bookingReference})`,
          badgeText: 'BOOKED • CONFIRMED',
          heading: 'Your Booking is Confirmed!',
          message: `Great news! The owner has confirmed your booking request for "${existing.property.title}" (${existing.property.priceDisplay}). Your status is now BOOKED.`,
          reference: bookingReference,
          ctaLabel: 'View BOOKED Status',
          ctaPath: '/deals?tab=buyer',
        }).catch(() => {});
      }

      return NextResponse.json({
        success: true,
        message: 'Booking confirmed! Buyer status updated to BOOKED and notification sent.',
        connection: updated,
      });
    }

    // Booking Flow: Seller/Owner declines booking request
    if (action === 'DECLINE_BOOKING') {
      if (!isSeller && !isAdmin) {
        return NextResponse.json(
          { success: false, message: 'Only the property owner can decline this booking.' },
          { status: 403 }
        );
      }

      if (existing.bookingStatus === 'BOOKED' && !isAdmin) {
        return NextResponse.json(
          { success: false, message: 'An already confirmed booking cannot be declined here.' },
          { status: 400 }
        );
      }

      const updated = await prisma.propertyConnection.update({
        where: { id },
        data: {
          bookingStatus: 'DECLINED',
          sellerNote: note !== undefined ? note?.trim() || null : existing.sellerNote,
        },
        include: INCLUDE_SPEC,
      });

      await createAppNotification({
        userId: existing.buyerId,
        type: 'BOOKING_DECLINED',
        title: 'Booking Request Declined',
        message: `Your booking request for "${existing.property.title}" was declined by the owner.`,
        link: '/deals?tab=buyer',
      });

      await syncChatNotification(
        existing.propertyId,
        existing.buyerId,
        existing.ownerId,
        user.id,
        `Booking Request Declined for "${existing.property.title}"`,
        `Your booking request for "${existing.property.title}" was declined by the owner.${note?.trim() ? `\nReason: ${note.trim()}` : ''}`
      );

      if (existing.buyer?.email) {
        sendBookingNotificationEmail({
          toEmail: existing.buyer.email,
          toName: existing.buyer.name || 'Buyer',
          subject: `Booking Request Update: ${existing.property.title}`,
          badgeText: 'Booking Declined',
          heading: 'Booking Request Declined',
          message: `The owner was unable to confirm your booking request for "${existing.property.title}".${note?.trim() ? ` Note: ${note.trim()}` : ' You can message the owner or explore other listings.'}`,
          reference: existing.leadId || null,
          ctaLabel: 'View My Visits & Deals',
          ctaPath: '/deals?tab=buyer',
        }).catch(() => {});
      }

      return NextResponse.json({
        success: true,
        message: 'Booking request declined. Buyer has been notified.',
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

      const otherUserId = isSeller ? existing.buyerId : existing.ownerId;
      const otherTab = isSeller ? 'buyer' : 'seller';

      let friendlyMessage = 'Confirmation saved! Waiting for the other party to confirm.';
      if (outcome === 'DEAL_VERIFIED') {
        friendlyMessage = `Deal Verified! Both parties confirmed — property is now marked ${result.propertyUpdatedStatus} (unavailable).`;
        await Promise.all([
          createAppNotification({
            userId: existing.buyerId,
            type: 'DEAL_VERIFIED',
            title: 'Deal Verified!',
            message: `Both parties confirmed "${existing.property.title}". Status: ${result.propertyUpdatedStatus}.`,
            link: '/deals?tab=buyer',
          }),
          createAppNotification({
            userId: existing.ownerId,
            type: 'DEAL_VERIFIED',
            title: 'Deal Verified!',
            message: `Both parties confirmed "${existing.property.title}". Property marked ${result.propertyUpdatedStatus}.`,
            link: '/deals?tab=seller',
          }),
        ]);
      } else if (outcome === 'UNDER_VERIFICATION') {
        friendlyMessage = 'Responses differ — deal is now Under Verification for Admin review.';
        await createAppNotification({
          userId: otherUserId,
          type: 'DEAL_UNDER_VERIFICATION',
          title: 'Deal Under Verification',
          message: `Responses differed for "${existing.property.title}". Our review team will finalize it.`,
          link: `/deals?tab=${otherTab}`,
        });
      } else if (outcome === 'DEAL_UNSUCCESSFUL') {
        friendlyMessage = 'Both parties confirmed no deal — marked unsuccessful. Property remains available.';
        await createAppNotification({
          userId: otherUserId,
          type: 'DEAL_UNSUCCESSFUL',
          title: 'Deal Marked Unsuccessful',
          message: `Both parties confirmed no deal for "${existing.property.title}".`,
          link: `/deals?tab=${otherTab}`,
        });
      } else if (outcome === 'AWAITING_CONFIRMATION') {
        await createAppNotification({
          userId: otherUserId,
          type: 'DEAL_CONFIRM_NEEDED',
          title: 'Action Needed: Confirm Deal Status',
          message: `The ${isSeller ? 'seller' : 'buyer'} confirmed ${confirmation} for "${existing.property.title}". Please add your confirmation.`,
          link: `/deals?tab=${otherTab}`,
        });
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
