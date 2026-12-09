/**
 * Airbnb / Booking.com stays arrive through the iCal sync as blocked_dates
 * rows. The sync deletes and re-creates a row whenever a reservation's dates
 * change, so its id is not stable. The channel's own event id is, which makes
 * it the key that payments entered for the stay hang on. A row with no event
 * id falls back to its dates.
 */
export function channelKeyOf(block: {
  external_uid: string | null;
  start_date: string;
  end_date: string;
}): string {
  return block.external_uid ?? `${block.start_date}|${block.end_date}`;
}

export const OTHER_INCOME_CATEGORIES = [
  "Walk-in / cash stay",
  "Safari or excursion",
  "Transfer",
  "Cleaning or extras",
  "Other",
] as const;

export const PAYMENT_METHODS = [
  "M-Pesa",
  "M-Pesa Paybill",
  "Bank transfer",
  "Cash",
  "Card",
  "Airbnb payout",
  "Booking.com payout",
] as const;
