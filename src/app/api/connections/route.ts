import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthUser } from '@/lib/auth';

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
    const { propertyId, visitDate, visitTimeSlot, buyerNote } = body;

    if (!propertyId) {
      return NextResponse.json(
        { success: false, message: 'Property ID is required.' },
        { status: 400 }
      );
    }

    const property = await prisma.property.findUnique({
      where: { id: propertyId },
      select: { id: true, ownerId: true, status: true, title: true, purpose: true },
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

    // Ensure a 2-way chat thread exists & drop a clean intro message on new requests so both stay notified
    if (!existing) {
      try {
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
            lastMessage: `Visit / Connect Request${visitDate ? ` for ${visitDate}` : ''}`,
            lastMessageAt: new Date(),
          },
          update: {},
        });

        const scheduleText = [
          `Hi! I have requested to connect / schedule a visit for "${property.title}".`,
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

    return NextResponse.json({
      success: true,
      message: existing
        ? 'Visit request details updated!'
        : 'Connection & visit request sent! Seller will accept to generate your Lead ID.',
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
