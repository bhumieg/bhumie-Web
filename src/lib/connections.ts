import crypto from 'crypto';

export type DealConfirmationValue = 'PENDING' | 'YES' | 'NO';
export type DealOutcomeValue =
  | 'IN_PROGRESS'
  | 'AWAITING_CONFIRMATION'
  | 'DEAL_VERIFIED'
  | 'UNDER_VERIFICATION'
  | 'DEAL_UNSUCCESSFUL';

/**
 * Generates a unique human-friendly Lead ID when seller accepts a buyer request.
 * Example: BHM-2026-8F4K2A
 */
export function generateLeadId(): string {
  const year = new Date().getFullYear();
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return `BHM-${year}-${code}`;
}

/**
 * Generates a unique Booking Reference when the owner/seller confirms a booking request.
 * Example: BKG-2027-9K4M2P
 */
export function generateBookingReference(): string {
  const year = new Date().getFullYear();
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return `BKG-${year}-${code}`;
}

/**
 * Computes the Dual Confirmation System outcome strictly from seller + buyer responses.
 */
export function computeDealOutcome(
  sellerConfirmation: DealConfirmationValue,
  buyerConfirmation: DealConfirmationValue
): {
  outcome: DealOutcomeValue;
  shouldCloseStage: boolean;
  shouldMarkUnavailable: boolean;
} {
  if (sellerConfirmation === 'YES' && buyerConfirmation === 'YES') {
    return {
      outcome: 'DEAL_VERIFIED',
      shouldCloseStage: true,
      shouldMarkUnavailable: true,
    };
  }

  if (sellerConfirmation === 'NO' && buyerConfirmation === 'NO') {
    return {
      outcome: 'DEAL_UNSUCCESSFUL',
      shouldCloseStage: true,
      shouldMarkUnavailable: false,
    };
  }

  if (
    (sellerConfirmation === 'YES' && buyerConfirmation === 'NO') ||
    (sellerConfirmation === 'NO' && buyerConfirmation === 'YES')
  ) {
    return {
      outcome: 'UNDER_VERIFICATION',
      shouldCloseStage: true,
      shouldMarkUnavailable: false,
    };
  }

  if (sellerConfirmation !== 'PENDING' || buyerConfirmation !== 'PENDING') {
    return {
      outcome: 'AWAITING_CONFIRMATION',
      shouldCloseStage: false,
      shouldMarkUnavailable: false,
    };
  }

  return {
    outcome: 'IN_PROGRESS',
    shouldCloseStage: false,
    shouldMarkUnavailable: false,
  };
}
