"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/auth";
import { actionError, actionSuccess, type ActionState } from "@/lib/action-state";
import { channelKeyOf, OTHER_INCOME_CATEGORIES } from "@/lib/channel-stays";
import { formatMoney } from "@/lib/format";
import type { BlockedDate } from "@/lib/types";

/**
 * Money received that is not against one of our own bookings: payouts for
 * Airbnb / Booking.com stays, and standalone income. Both go in the same
 * ledger as booking payments, so the Reports tab sees everything in one place.
 */

const money = z.preprocess(
  (v) => (typeof v === "string" && v.trim() ? Number(v) : undefined),
  z.number().finite(),
);
const optionalMoney = z.preprocess(
  (v) => (typeof v === "string" && v.trim() ? Number(v) : undefined),
  z.number().finite().min(0).optional(),
);
const optionalText = (max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() ? v.trim() : undefined),
    z.string().max(max).optional(),
  );
const isoDate = z.preprocess(
  (v) => (typeof v === "string" && v.trim() ? v.trim() : undefined),
  z.iso.date("Please choose a valid date"),
);

function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

// =====================================================================
// A payout for a synced Airbnb / Booking.com stay
// =====================================================================
const channelSchema = z.object({
  blockId: z.uuid(),
  guestName: z.string().trim().min(2, "Enter the guest's name").max(160),
  amount: money.pipe(z.number().gt(0, "Enter the amount received")),
  grossAmount: optionalMoney,
  feeAmount: optionalMoney,
  currency: z.string().trim().length(3, "Use a 3-letter currency code").toUpperCase(),
  paidOn: isoDate,
  method: optionalText(80),
  reference: optionalText(120),
  notes: optionalText(600),
});

export async function recordChannelPayment(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const parsed = channelSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return actionError("Please check the highlighted fields.", fieldErrors(parsed.error));
  }
  const v = parsed.data;
  const db = supabaseAdmin();

  const { data: blockRow } = await db
    .from("blocked_dates")
    .select("*")
    .eq("id", v.blockId)
    .maybeSingle();
  const block = blockRow as BlockedDate | null;
  if (!block || (block.source !== "airbnb" && block.source !== "booking_com")) {
    return actionError("That synced reservation no longer exists. Refresh the page.");
  }

  const { data: apartment } = block.apartment_id
    ? await db.from("apartments").select("name").eq("id", block.apartment_id).maybeSingle()
    : { data: null };

  const { error } = await db.from("booking_payments").insert({
    entry_type: "channel",
    booking_id: null,
    kind: "payout",
    amount: v.amount,
    gross_amount: v.grossAmount ?? null,
    fee_amount: v.feeAmount ?? null,
    currency: v.currency,
    paid_on: v.paidOn,
    method: v.method ?? (block.source === "airbnb" ? "Airbnb payout" : "Booking.com payout"),
    reference: v.reference ?? null,
    notes: v.notes ?? null,
    label: v.guestName,
    channel_source: block.source,
    channel_apartment_id: block.apartment_id,
    channel_key: channelKeyOf(block),
    apartment_name: (apartment?.name as string | undefined) ?? null,
    stay_start: block.start_date,
    stay_end: block.end_date,
  });
  if (error) return actionError(`Could not record the payment: ${error.message}`);

  revalidatePath("/admin/bookings");
  revalidatePath("/admin/reports");
  revalidatePath(`/admin/reports/channel/${v.blockId}`);

  return actionSuccess("Payment recorded", {
    detail: `${formatMoney(v.amount, v.currency)} received for ${v.guestName}.`,
  });
}

// =====================================================================
// Standalone income
// =====================================================================
const otherSchema = z.object({
  category: z.enum(OTHER_INCOME_CATEGORIES),
  label: z.string().trim().min(2, "Say who paid or what it was for").max(160),
  amount: money.pipe(z.number().gt(0, "Enter the amount received")),
  currency: z.string().trim().length(3, "Use a 3-letter currency code").toUpperCase(),
  paidOn: isoDate,
  method: optionalText(80),
  reference: optionalText(120),
  notes: optionalText(600),
});

export async function recordOtherIncome(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const parsed = otherSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return actionError("Please check the highlighted fields.", fieldErrors(parsed.error));
  }
  const v = parsed.data;

  const { error } = await supabaseAdmin().from("booking_payments").insert({
    entry_type: "other",
    booking_id: null,
    kind: "other",
    amount: v.amount,
    currency: v.currency,
    paid_on: v.paidOn,
    method: v.method ?? null,
    reference: v.reference ?? null,
    notes: v.notes ?? null,
    label: v.label,
    category: v.category,
  });
  if (error) return actionError(`Could not record the income: ${error.message}`);

  revalidatePath("/admin/reports");

  return actionSuccess("Income recorded", {
    detail: `${formatMoney(v.amount, v.currency)} · ${v.category}.`,
  });
}

// =====================================================================
// Removing an entry made by mistake
// =====================================================================
/** Channel and standalone entries only. Booking payments are removed on the booking. */
export async function deleteLedgerEntry(formData: FormData): Promise<void> {
  await requireAdmin();

  const id = String(formData.get("id") ?? "");
  if (!z.uuid().safeParse(id).success) return;

  await supabaseAdmin()
    .from("booking_payments")
    .delete()
    .eq("id", id)
    .neq("entry_type", "booking");

  revalidatePath("/admin/bookings");
  revalidatePath("/admin/reports");
  const back = String(formData.get("back") ?? "");
  if (back.startsWith("/admin/")) revalidatePath(back);
}
