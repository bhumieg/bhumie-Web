import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';
import { sendBookingNotificationEmail } from '@/lib/brevo';

export const dynamic = 'force-dynamic';

/**
 * GET /api/connections
 * - ?propertyId=xxx -> returns the current buyer's connection for that property (or seller's incoming count)
 * - ?role=buyer|seller|all -> returns connections list for dashboard
 */
export async function GET(req: NextRequest) {
  try {
    const user = await getAuthUser(req);
    if (!user) {
      return NextResponse.json(
        { success: false, message: 'Please log in to view your visits & deals.' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(req.url);
    const propertyId = searchParams.get('propertyId');
    const role = (searchParams.get('role') || 'all').toLowerCase();

    if (propertyId) {
      const connection = await prisma.propertyConnection.findUnique({
        where: {
          propertyId_buyerId: {
            propertyId,
            buyerId: user.id,
          },
        },
        include: {
          owner: { select: { id: true, name: true, email: true, phone: true, avatar: true } },
          buyer: { select: { id: true, name: true, email: true, phone: true, avatar: true } },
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
        },
      });

      const incomingCount = await prisma.propertyConnection.count({
        where: { propertyId, ownerId: user.id },
      });

      return NextResponse.json({
        success: true,
        connection,
        incomingCount,
      });
    }

    const includeSpec = {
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

    const [asBuyer, asSeller] = await Promise.all([
      role === 'seller'
        ? Promise.resolve([])
        : prisma.propertyConnection.findMany({
            where: { buyerId: user.id },
            include: includeSpec,
            orderBy: { updatedAt: 'desc' },
          }),
      role === 'buyer'
        ? Promise.resolve([])
        : prisma.propertyConnection.findMany({
            where: { ownerId: user.id },
            include: includeSpec,
            orderBy: { updatedAt: 'desc' },
          }),
    ]);

    return NextResponse.json({
      success: true,
      buyerConnections: asBuyer,
      sellerConnections: asSeller,
      counts: {
        asBuyer: asBuyer.length,
        asSeller: asSeller.length,
        pendingRequests: asSeller.filter((c) => c.stage === 'REQUESTED').length,
        pendingBookings: asSeller.filter((c) => c.bookingStatus === 'PENDING').length,
        confirmedBookingsBuyer: asBuyer.filter((c) => c.bookingStatus === 'BOOKED').length,
        confirmedBookingsSeller: asSeller.filter((c) => c.bookingStatus === 'BOOKED').length,
        awaitingBuyerConfirm: asBuyer.filter(
          (c) =>
            c.stage !== 'DECLINED' &&
            c.sellerConfirmation !== 'PENDING' &&
            c.buyerConfirmation === 'PENDING'
        ).length,
        awaitingSellerConfirm: asSeller.filter(
          (c) =>
            c.stage !== 'DECLINED' &&
            c.buyerConfirmation !== 'PENDING' &&
            c.sellerConfirmation === 'PENDING'
        ).length,
      },
    });
  } catch (error: any) {
    console.error('GET /api/connections error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to load connections.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/connections
 * Step 2: Buyer initiates Connect / Schedule Visit request on a property.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getAuthUser(req);
    if (!user) {
      return NextResponse.json(
        { success: false, message: 'Please log in to connect or schedule a visit.' },
        { status: 401 }
      );
    }

    const body = await req.json();
    const { propertyId, visitDate, visitTimeSlot, buyerNote, requestBooking } = body;
    const wantsBooking = Boolean(requestBooking);

    if (!propertyId) {
      return NextResponse.json(
        { success: false, message: 'Property ID is required.' },
        { status: 400 }
      );
    }

    const property = await prisma.property.findUnique({
      where: { id: propertyId },
      select: {
        id: true,
        ownerId: true,
        status: true,
        title: true,
        purpose: true,
        priceDisplay: true,
        owner: { select: { id: true, name: true, email: true } },
      },
    });

    if (!property) {
      return NextResponse.json(
        { success: false, message: 'Property not found.' },
        { status: 404 }
      );
    }

    if (property.ownerId === user.id) {
      return NextResponse.json(
        { success: false, message: 'You cannot send a visit request to your own property.' },
        { status: 400 }
      );
    }

    if (property.status === 'SOLD' || property.status === 'RENTED') {
      return NextResponse.json(
        {
          success: false,
          message: `This property is currently marked ${property.status} and is unavailable.`,
        },
        { status: 400 }
      );
    }

    const existing = await prisma.propertyConnection.findUnique({
      where: {
        propertyId_buyerId: {
          propertyId,
          buyerId: user.id,
        },
      },
    });

    const isNewBookingRequest =
      wantsBooking &&
      (!existing || (existing.bookingStatus !== 'PENDING' && existing.bookingStatus !== 'BOOKED'));

    let connection;
    if (existing) {
      // Allow updating visit schedule or re-requesting after decline / unsuccessful deal
      const shouldResetToRequested =
        existing.stage === 'DECLINED' || existing.dealOutcome === 'DEAL_UNSUCCESSFUL';

      connection = await prisma.propertyConnection.update({
        where: { id: existing.id },
        data: {
          visitDate: visitDate !== undefined ? visitDate : existing.visitDate,
          visitTimeSlot: visitTimeSlot !== undefined ? visitTimeSlot : existing.visitTimeSlot,
          buyerNote: buyerNote !== undefined ? buyerNote?.trim() || null : existing.buyerNote,
          ...(isNewBookingRequest
            ? {
                bookingStatus: 'PENDING',
                bookingRequestedAt: new Date(),
                bookingNote: buyerNote?.trim() || existing.bookingNote,
              }
            : {}),
          ...(shouldResetToRequested
            ? {
                stage: 'REQUESTED',
                sellerConfirmation: 'PENDING',
                buyerConfirmation: 'PENDING',
                sellerConfirmedAt: null,
                buyerConfirmedAt: null,
                dealOutcome: 'IN_PROGRESS',
                negotiationStatus: 'VISIT_SCHEDULED',
              }
            : {}),
        },
        include: {
          owner: { select: { id: true, name: true, email: true, phone: true, avatar: true } },
          buyer: { select: { id: true, name: true, email: true, phone: true, avatar: true } },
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
        },
      });
    } else {
      connection = await prisma.propertyConnection.create({
        data: {
          propertyId,
          buyerId: user.id,
          ownerId: property.ownerId,
          stage: 'REQUESTED',
          viewedAt: new Date(),
          visitDate: visitDate || null,
          visitTimeSlot: visitTimeSlot || null,
          buyerNote: buyerNote?.trim() || null,
          negotiationStatus: 'VISIT_SCHEDULED',
          ...(wantsBooking
            ? {
                bookingStatus: 'PENDING',
                bookingRequestedAt: new Date(),
                bookingNote: buyerNote?.trim() || null,
              }
            : {}),
        },
        include: {
          owner: { select: { id: true, name: true, email: true, phone: true, avatar: true } },
          buyer: { select: { id: true, name: true, email: true, phone: true, avatar: true } },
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
        },
      });
    }

    const buyerName = connection.buyer?.name || connection.buyer?.email?.split('@')[0] || 'A buyer';

    // Ensure seller receives persistent in-app notification on new visit/booking requests
    if (!existing || isNewBookingRequest) {
      try {
        await prisma.notification.create({
          data: {
            userId: property.ownerId,
            type: isNewBookingRequest ? 'BOOKING_REQUEST' : 'VISIT_REQUEST',
            title: isNewBookingRequest ? 'New Booking Request!' : 'New Visit Request',
            message: isNewBookingRequest
              ? `${buyerName} sent a booking request for "${property.title}". Open Incoming Leads to confirm.`
              : `${buyerName} requested to connect / schedule a visit for "${property.title}".`,
            link: '/deals?tab=seller',
          },
        });
      } catch {
        // Non-blocking notification insert
      }
    }

    // Ensure a 2-way chat thread exists & drop a clean intro message on new requests / booking requests
    if (!existing || isNewBookingRequest) {
      try {
        const preview = isNewBookingRequest
          ? `Booking Request for "${property.title}"`
          : `Visit / Connect Request${visitDate ? ` for ${visitDate}` : ''}`;

        const convo = await prisma.conversation.upsert({
          where: {
            propertyId_buyerId: {
              propertyId,
              buyerId: user.id,
            },
          },
          create: {
            propertyId,
            buyerId: user.id,
            ownerId: property.ownerId,
            lastMessage: preview,
            lastMessageAt: new Date(),
          },
          update: {
            lastMessage: preview,
            lastMessageAt: new Date(),
          },
        });

        const scheduleText = [
          isNewBookingRequest
            ? `Hi! I have sent a Booking Request for "${property.title}". Please confirm my booking.`
            : `Hi! I have requested to connect / schedule a visit for "${property.title}".`,
          visitDate ? `Preferred Date: ${visitDate}${visitTimeSlot ? ` (${visitTimeSlot})` : ''}` : '',
          buyerNote?.trim() ? `Note: ${buyerNote.trim()}` : '',
        ]
          .filter(Boolean)
          .join('\n');

        await prisma.chatMessage.create({
          data: {
            conversationId: convo.id,
            senderId: user.id,
            text: scheduleText,
            isRead: false,
          },
        });
      } catch {
        // Non-blocking chat sync
      }
    }

    // Non-blocking email alert to seller/owner
    if ((!existing || isNewBookingRequest) && property.owner?.email) {
      sendBookingNotificationEmail({
        toEmail: property.owner.email,
        toName: property.owner.name || 'Owner',
        subject: isNewBookingRequest
          ? `New Booking Request: ${property.title}`
          : `New Visit Request: ${property.title}`,
        badgeText: isNewBookingRequest ? 'Booking Request' : 'Visit Request',
        heading: isNewBookingRequest ? 'New Booking Request Received' : 'New Buyer Visit Request',
        message: isNewBookingRequest
          ? `${buyerName} has sent a booking request for "${property.title}" (${property.priceDisplay}). Please review and confirm or decline from your Incoming Leads dashboard.`
          : `${buyerName} has requested to connect and schedule a visit for "${property.title}".${visitDate ? ` Preferred date: ${visitDate}${visitTimeSlot ? ` (${visitTimeSlot})` : ''}.` : ''}`,
        reference: connection.leadId || null,
        ctaLabel: isNewBookingRequest ? 'Review & Confirm Booking' : 'View Incoming Request',
        ctaPath: '/deals?tab=seller',
      }).catch(() => {});
    }

    const message = isNewBookingRequest
      ? 'Booking request sent to owner! You will be notified once confirmed.'
      : existing
      ? 'Visit request details updated!'
      : 'Connection & visit request sent! Seller will accept to generate your Lead ID.';

    return NextResponse.json({
      success: true,
      message,
      connection,
    });
  } catch (error: any) {
    console.error('POST /api/connections error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to submit connection request.' },
      { status: 500 }
    );
  }
}
