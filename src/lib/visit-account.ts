import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { PAYMENT_KIND_LABEL } from "@/lib/documents";
import { formatDate } from "@/lib/format";
import type { AccountSummary, Booking, BookingPayment, DocumentLine } from "@/lib/types";

const round = (n: number) => Math.round(n * 100) / 100;

export interface VisitAccount {
  /** Active (not cancelled) stays of the visit, in date order. */
  stays: Booking[];
  summary: AccountSummary;
}

/**
 * Money across every linked stay of a visit, worked out from the payment
 * ledger. Returns null when the booking has no linked stays, so callers fall
 * back to an ordinary single-booking document.
 */
export async function getVisitAccount(
  bookingId: string,
  asOfPaymentId?: string,
): Promise<VisitAccount | null> {
  return getAccount(bookingId, "visit", asOfPaymentId);
}

/** The same figures for a single booking on its own. */
export async function getBookingAccount(
  bookingId: string,
  asOfPaymentId?: string,
): Promise<VisitAccount | null> {
  return getAccount(bookingId, "booking", asOfPaymentId);
}

async function getAccount(
  bookingId: string,
  scope: "booking" | "visit",
  asOfPaymentId?: string,
): Promise<VisitAccount | null> {
  const db = supabaseAdmin();

  const { data: base } = await db
    .from("bookings")
    .select("*")
    .eq("id", bookingId)
    .maybeSingle();
  const booking = base as Booking | null;
  if (!booking) return null;

  let stays: Booking[] = [booking];
  if (scope === "visit") {
    if (!booking.stay_group_id) return null;
    const { data: siblings } = await db
      .from("bookings")
      .select("*")
      .eq("stay_group_id", booking.stay_group_id)
      .neq("booking_status", "cancelled")
      .order("check_in");
    stays = ((siblings as Booking[]) ?? []).filter((s) => s.currency === booking.currency);
    if (stays.length < 2) return null;
  }

  const refs = new Map(stays.map((s) => [s.id, s.booking_reference]));
  const { data: rows } = await db
    .from("booking_payments")
    .select("*")
    .in("booking_id", stays.map((s) => s.id))
    .order("paid_on")
    .order("created_at");
  let payments = (rows as BookingPayment[]) ?? [];

  // A receipt for one payment shows the account as it was right after that
  // payment: later payments are left out, so the balance never changes.
  const asOfIndex = asOfPaymentId ? payments.findIndex((p) => p.id === asOfPaymentId) : -1;
  if (asOfIndex >= 0) payments = payments.slice(0, asOfIndex + 1);

  const total = round(stays.reduce((n, s) => n + Number(s.total_snapshot), 0));
  const paid = round(payments.reduce((n, p) => n + Number(p.amount), 0));

  return {
    stays,
    summary: {
      scope,
      ...(asOfIndex >= 0 ? { asOfPaymentId } : {}),
      total,
      depositRequired: round(stays.reduce((n, s) => n + Number(s.deposit_required), 0)),
      paid,
      balance: Math.max(0, round(total - paid)),
      payments: payments.map((p) => ({
        date: p.paid_on,
        kind: p.kind,
        method: p.method,
        reference: p.reference,
        amount: Number(p.amount),
        bookingReference: refs.get(p.booking_id) ?? "",
      })),
    },
  };
}

/** One receipt line per payment received, across all stays. */
export function receiptLinesFromSummary(summary: AccountSummary): DocumentLine[] {
  return summary.payments.map((p) => ({
    description: [
      `${PAYMENT_KIND_LABEL[p.kind]} — ${formatDate(p.date)}`,
      p.method,
      p.reference,
      `(${p.bookingReference})`,
    ]
      .filter(Boolean)
      .join(" · "),
    quantity: 1,
    unit_price: p.amount,
  }));
}
