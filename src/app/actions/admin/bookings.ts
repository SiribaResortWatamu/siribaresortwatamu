"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/auth";
import { actionError, actionSuccess, type ActionState } from "@/lib/action-state";
import { quoteStay, nightsBetween } from "@/lib/pricing";
import { getSettings } from "@/lib/data/settings";
import { sendMail } from "@/lib/email";
import { formatDate, formatMoney } from "@/lib/format";
import { siteUrl } from "@/lib/env";
import { syncAllApartments } from "@/lib/sync";
import type { Apartment, Booking } from "@/lib/types";

/**
 * Booking operations for staff.
 *
 * Pricing is recalculated here on every change rather than trusted from the
 * form, exactly as on the public side. The only figures a member of staff can
 * type directly are the ones that are genuinely manual: a negotiated total,
 * a deposit, and payments received.
 */

const isoDate = z.iso.date("Please choose a valid date");

function textField(value: FormDataEntryValue | null): string | null {
  const text = typeof value === "string" ? value.trim() : "";
  return text || null;
}

function numberField(value: FormDataEntryValue | null, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** Turns a database constraint violation into something a person can act on. */
function describeBookingError(error: { code?: string; message: string }): string {
  if (error.code === "23P01") {
    return "Those dates clash with another booking or a blocked period for this accommodation.";
  }
  if (/unavailable for this accommodation/i.test(error.message)) {
    return error.message;
  }
  return error.message;
}

// =====================================================================
// Create (manual / phone / WhatsApp booking)
// =====================================================================
const createSchema = z
  .object({
    apartmentId: z.uuid("Choose an accommodation"),
    checkIn: isoDate,
    checkOut: isoDate,
    guests: z.coerce.number().int().min(1),
    name: z.string().trim().min(2, "Guest name is required"),
    // Optional for staff: walk-ins and phone bookings often have none.
    email: z.union([z.literal(""), z.email("That email does not look right")]).optional(),
    phone: z.string().trim().max(40).optional().or(z.literal("")),
    source: z.enum(["website", "airbnb", "booking_com", "admin", "whatsapp", "other"]),
    bookingStatus: z.enum(["pending", "held", "confirmed"]),
  })
  .refine((v) => nightsBetween(v.checkIn, v.checkOut) >= 1, {
    message: "Check-out must be after check-in",
    path: ["checkOut"],
  });

export async function createAdminBooking(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const parsed = createSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "form");
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return actionError("Please check the highlighted fields.", fieldErrors);
  }

  const input = parsed.data;
  const db = supabaseAdmin();

  const linkedFromRaw = String(formData.get("linkedFrom") ?? "");
  const linkedFromId = z.uuid().safeParse(linkedFromRaw).success ? linkedFromRaw : null;

  const { data: apartmentRow } = await db
    .from("apartments")
    .select("*")
    .eq("id", input.apartmentId)
    .maybeSingle();

  const apartment = apartmentRow as Apartment | null;
  if (!apartment) return actionError("That accommodation no longer exists.");

  const baseQuote = quoteStay(apartment, input.checkIn, input.checkOut);

  // Another stay for a guest who already paid the cleaning fee on the first
  // one should not be charged it again. The deposit follows the new total.
  const waiveCleaning = linkedFromId !== null && formData.get("waiveCleaning") === "on";
  const quote = waiveCleaning
    ? {
        ...baseQuote,
        cleaningFee: 0,
        total: baseQuote.accommodationTotal,
        depositRequired:
          Math.round(baseQuote.accommodationTotal * (apartment.deposit_percent ?? 0)) / 100,
      }
    : baseQuote;

  // Staff may override the total for a negotiated rate; blank means "use the
  // calculated figure", and a typed figure is still bounded by the server.
  const overrideTotal = formData.get("total");
  const total =
    typeof overrideTotal === "string" && overrideTotal.trim()
      ? Math.max(0, numberField(overrideTotal))
      : quote.total;

  const depositField = formData.get("deposit");
  const deposit =
    typeof depositField === "string" && depositField.trim()
      ? Math.max(0, numberField(depositField))
      : quote.depositRequired;

  // Linking: join the source booking's group, starting one if it has none.
  // The source is only updated after the new booking has saved, so a clash
  // never leaves a half-made group behind.
  let stayGroupId: string | null = null;
  let sourceNeedsGroup = false;
  if (linkedFromId) {
    const { data: source } = await db
      .from("bookings")
      .select("id, stay_group_id")
      .eq("id", linkedFromId)
      .maybeSingle();
    if (!source) return actionError("The booking you are adding a stay to no longer exists.");
    stayGroupId = (source.stay_group_id as string | null) ?? crypto.randomUUID();
    sourceNeedsGroup = !source.stay_group_id;
  }

  const guest = await upsertGuest({
    name: input.name,
    email: input.email || null,
    phone: input.phone || null,
  });

  const { data, error } = await db
    .from("bookings")
    .insert({
      guest_id: guest,
      apartment_id: apartment.id,
      apartment_name_snapshot: apartment.name,
      guest_name_snapshot: input.name,
      guest_email_snapshot: input.email ? input.email.toLowerCase() : null,
      guest_phone_snapshot: input.phone || null,
      check_in: input.checkIn,
      check_out: input.checkOut,
      guests_count: input.guests,
      rate_snapshot: quote.rate,
      cleaning_fee_snapshot: quote.cleaningFee,
      total_snapshot: total,
      currency: quote.currency,
      deposit_required: deposit,
      booking_status: input.bookingStatus,
      source: input.source,
      notes: textField(formData.get("notes")),
      special_requests: textField(formData.get("specialRequests")),
      stay_group_id: stayGroupId,
      confirmed_at: input.bookingStatus === "confirmed" ? new Date().toISOString() : null,
    })
    .select("id, booking_reference")
    .single();

  if (error) return actionError(describeBookingError(error));

  // An amount taken at booking time goes into the payment ledger like any other.
  const initialPaid = Math.max(0, numberField(formData.get("amountPaid")));
  if (initialPaid > 0) {
    await db.from("booking_payments").insert({
      booking_id: data.id,
      amount: initialPaid,
      kind: initialPaid >= total ? "full" : "deposit",
      notes: "Taken when the booking was created",
    });
  }

  if (sourceNeedsGroup && linkedFromId) {
    await db.from("bookings").update({ stay_group_id: stayGroupId }).eq("id", linkedFromId);
    revalidatePath(`/admin/bookings/${linkedFromId}`);
  }

  revalidatePath("/admin/bookings");
  revalidatePath("/admin/calendar");
  revalidatePath(`/accommodation/${apartment.slug}`);

  redirect(`/admin/bookings/${data.id}?created=1`);
}

// =====================================================================
// Update an existing booking
// =====================================================================
export async function updateBooking(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const id = String(formData.get("id") ?? "");
  if (!id) return actionError("Unknown booking.");

  const db = supabaseAdmin();
  const { data: existingRow } = await db
    .from("bookings")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  const existing = existingRow as Booking | null;
  if (!existing) return actionError("That booking no longer exists.");

  const checkIn = String(formData.get("checkIn") ?? existing.check_in);
  const checkOut = String(formData.get("checkOut") ?? existing.check_out);

  if (nightsBetween(checkIn, checkOut) < 1) {
    return actionError("Check-out must be after check-in.", {
      checkOut: "Must be after check-in",
    });
  }

  // Moving to a different accommodation keeps the booking, its guest, its
  // payments and its documents; only the room, its rate and the price change.
  const requestedApartmentId = String(formData.get("apartmentId") ?? existing.apartment_id ?? "");
  const apartmentChanged =
    requestedApartmentId !== "" && requestedApartmentId !== (existing.apartment_id ?? "");

  const { data: apartmentRow } = await db
    .from("apartments")
    .select("*")
    .eq("id", apartmentChanged ? requestedApartmentId : (existing.apartment_id ?? ""))
    .maybeSingle();

  const apartment = apartmentRow as Apartment | null;
  if (apartmentChanged && !apartment) return actionError("That accommodation no longer exists.");

  const guestsCount = Math.max(1, numberField(formData.get("guests"), existing.guests_count));

  if (apartmentChanged && apartment) {
    if (guestsCount > apartment.max_guests) {
      return actionError(
        `${apartment.name} sleeps up to ${apartment.max_guests} guests, and this booking has ${guestsCount}.`,
        { apartmentId: `Sleeps ${apartment.max_guests}` },
      );
    }
    if (apartment.currency !== existing.currency) {
      const { count } = await db
        .from("booking_payments")
        .select("id", { count: "exact", head: true })
        .eq("booking_id", id);
      if ((count ?? 0) > 0) {
        return actionError(
          `${apartment.name} is priced in ${apartment.currency} but this booking is in ${existing.currency} and already has payments recorded. Remove the payments first, or pick an accommodation priced in ${existing.currency}.`,
          { apartmentId: "Different currency" },
        );
      }
    }
  }

  // Re-price whenever the dates or the accommodation change, unless staff
  // typed a different total than the one already on the booking.
  const datesChanged = checkIn !== existing.check_in || checkOut !== existing.check_out;

  const overrideTotal = formData.get("total");
  const typedTotal =
    typeof overrideTotal === "string" && overrideTotal.trim() !== ""
      ? Math.max(0, numberField(overrideTotal))
      : null;
  const hasOverride = typedTotal !== null && typedTotal !== Number(existing.total_snapshot);

  let total = existing.total_snapshot;
  let rate = existing.rate_snapshot;
  let cleaning = existing.cleaning_fee_snapshot;
  let currency = existing.currency;
  let quotedDeposit: number | null = null;

  if (apartment && (datesChanged || apartmentChanged)) {
    const quote = quoteStay(apartment, checkIn, checkOut);
    rate = quote.rate;
    cleaning = quote.cleaningFee;
    total = quote.total;
    if (apartmentChanged) {
      currency = quote.currency;
      quotedDeposit = quote.depositRequired;
    }
  }
  if (hasOverride) total = typedTotal;

  const typedDeposit = Math.max(0, numberField(formData.get("deposit")));
  const depositUntouched = typedDeposit === Number(existing.deposit_required);
  const deposit = quotedDeposit !== null && depositUntouched ? quotedDeposit : typedDeposit;

  const { error } = await db
    .from("bookings")
    .update({
      ...(apartmentChanged && apartment
        ? { apartment_id: apartment.id, apartment_name_snapshot: apartment.name }
        : {}),
      currency,
      check_in: checkIn,
      check_out: checkOut,
      guests_count: guestsCount,
      rate_snapshot: rate,
      cleaning_fee_snapshot: cleaning,
      total_snapshot: total,
      deposit_required: deposit,
      special_requests: textField(formData.get("specialRequests")),
      notes: textField(formData.get("notes")),
      guest_phone_snapshot: textField(formData.get("phone")),
    })
    .eq("id", id);

  if (error) return actionError(describeBookingError(error));

  revalidatePath(`/admin/bookings/${id}`);
  revalidatePath("/admin/bookings");
  revalidatePath("/admin/calendar");

  return actionSuccess(
    apartmentChanged && apartment ? `Moved to ${apartment.name}` : "Booking updated",
    apartmentChanged
      ? { detail: "The price was recalculated from the new accommodation's rate." }
      : undefined,
  );
}

// =====================================================================
// Status changes
// =====================================================================
export async function setBookingStatus(formData: FormData): Promise<void> {
  await requireAdmin();

  const id = String(formData.get("id") ?? "");
  const status = z
    .enum(["pending", "held", "confirmed", "cancelled", "completed", "no_show"])
    .safeParse(formData.get("status"));

  if (!id || !status.success) return;

  const db = supabaseAdmin();
  const now = new Date().toISOString();

  const patch: Record<string, unknown> = { booking_status: status.data };
  if (status.data === "confirmed") {
    patch.confirmed_at = now;
    patch.hold_expires_at = null; // a confirmed booking is no longer a hold
  }
  if (status.data === "cancelled") patch.cancelled_at = now;

  const { data, error } = await db
    .from("bookings")
    .update(patch)
    .eq("id", id)
    .select("*")
    .maybeSingle();

  // Tell the admin why instead of silently doing nothing, e.g. when another
  // booking or a block already occupies these dates.
  if (error) {
    const clash = error.code === "23P01" || /unavailable|overlap|conflict/i.test(error.message);
    const reason = clash
      ? "These dates are already taken by another booking or a block, so this booking cannot go back on the calendar. Change or remove the clashing entry first."
      : `Could not change the status: ${error.message}`;
    redirect(`/admin/bookings/${id}?statusError=${encodeURIComponent(reason)}`);
  }

  const booking = data as Booking | null;

  if (booking && (status.data === "confirmed" || status.data === "cancelled")) {
    await notifyGuestOfStatus(booking, status.data);
  }

  revalidatePath(`/admin/bookings/${id}`);
  revalidatePath("/admin/bookings");
  revalidatePath("/admin/calendar");
  revalidatePath("/admin");
}

async function notifyGuestOfStatus(booking: Booking, status: "confirmed" | "cancelled") {
  const settings = await getSettings();

  const rows = [
    { label: "Reference", value: booking.booking_reference },
    { label: "Accommodation", value: booking.apartment_name_snapshot },
    { label: "Check-in", value: formatDate(booking.check_in) },
    { label: "Check-out", value: formatDate(booking.check_out) },
    { label: "Guests", value: String(booking.guests_count) },
    {
      label: "Total",
      value: formatMoney(booking.total_snapshot, booking.currency),
    },
  ];

  const guestEmail = booking.guest_email_snapshot;
  if (status === "confirmed" && !guestEmail) return; // no email on file

  if (status === "confirmed") {
    await sendMail({
      to: guestEmail!,
      subject: `Your booking is confirmed — ${booking.booking_reference}`,
      heading: "Your booking is confirmed",
      intro: `Wonderful — your stay at Siriba Resort Watamu is confirmed. We look forward to welcoming you.`,
      rows: [
        ...rows,
        ...(booking.deposit_required > 0 && booking.amount_paid < booking.deposit_required
          ? [
              {
                label: "Deposit due",
                value: formatMoney(booking.deposit_required, booking.currency),
              },
            ]
          : []),
        ...(booking.balance > 0
          ? [
              {
                label: "Balance on arrival",
                value: formatMoney(booking.balance, booking.currency),
              },
            ]
          : []),
      ],
      body: [
        `Check-in is from ${settings?.check_in_time ?? "14:00"} and check-out is by ${settings?.check_out_time ?? "10:00"}.`,
        "We will send arrival directions a few days before you travel. If you need a transfer from the airport, just reply and we will arrange it.",
      ],
      cta: { label: "Plan your trip", href: `${siteUrl()}/safaris` },
    });
  } else {
    await Promise.allSettled([
      booking.guest_email_snapshot
        ? sendMail({
        to: booking.guest_email_snapshot,
        subject: `Your booking has been declined — ${booking.booking_reference}`,
        heading: "Your booking has been declined",
        intro:
          "We are sorry — we are unable to go ahead with this booking, and the dates have been released.",
        rows,
        body: [
          "If a refund is due under our cancellation policy, we will process it to the account the payment came from.",
          "If this was not what you intended, reply to this email and we will put it right.",
        ],
      })
        : Promise.resolve(),
      settings?.owner_email
        ? sendMail({
            to: settings.owner_email,
            subject: `Booking cancelled — ${booking.booking_reference}`,
            heading: "Booking cancelled",
            intro: `${booking.guest_name_snapshot}'s booking for ${booking.apartment_name_snapshot} has been cancelled.`,
            rows,
          })
        : Promise.resolve(),
    ]);
  }
}

// =====================================================================
// Payments
// =====================================================================
export async function recordPayment(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const id = String(formData.get("id") ?? "");
  if (!id) return actionError("Unknown booking.");

  const amount = numberField(formData.get("amount"));
  if (amount <= 0) {
    return actionError("Enter the amount received.", { amount: "Must be more than zero" });
  }

  const db = supabaseAdmin();
  const { data: existingRow } = await db
    .from("bookings")
    .select("stay_group_id, amount_paid, total_snapshot, currency, booking_reference, guest_email_snapshot, guest_name_snapshot, apartment_name_snapshot")
    .eq("id", id)
    .maybeSingle();

  if (!existingRow) return actionError("That booking no longer exists.");

  const newTotalPaid = Number(existingRow.amount_paid) + amount;

  const kind = z
    .enum(["deposit", "balance", "full"])
    .catch("balance")
    .parse(formData.get("kind"));
  const paidOn = textField(formData.get("date")) ?? new Date().toISOString().slice(0, 10);
  const method = textField(formData.get("method"));
  const reference = textField(formData.get("reference"));
  const notes = textField(formData.get("notes"));

  // Each payment is its own ledger row; a database trigger keeps
  // bookings.amount_paid equal to their sum.
  const { data: inserted, error } = await db
    .from("booking_payments")
    .insert({
      booking_id: id,
      amount,
      kind,
      method,
      reference,
      paid_on: paidOn,
      notes,
    })
    .select("id")
    .single();

  if (error || !inserted) return actionError(`Could not record the payment: ${error?.message ?? "unknown error"}`);

  // Latest payment details, kept on the booking for the receipt documents.
  await db
    .from("bookings")
    .update({
      payment_method: method,
      payment_reference: reference,
      payment_date: paidOn,
      payment_notes: notes,
    })
    .eq("id", id);

  const currency = String(existingRow.currency);
  const balance = Number(existingRow.total_snapshot) - newTotalPaid;

  if (formData.get("sendReceipt") === "on" && existingRow.guest_email_snapshot) {
    await sendMail({
      to: String(existingRow.guest_email_snapshot),
      subject: `Payment received — ${existingRow.booking_reference}`,
      heading: "Thank you, we have your payment",
      intro: `We have received ${formatMoney(amount, currency)} towards your stay.`,
      rows: [
        { label: "Reference", value: String(existingRow.booking_reference) },
        { label: "Accommodation", value: String(existingRow.apartment_name_snapshot) },
        { label: "Amount received", value: formatMoney(amount, currency) },
        { label: "Paid to date", value: formatMoney(newTotalPaid, currency) },
        {
          label: "Balance",
          value: balance > 0 ? formatMoney(balance, currency) : "Settled in full",
        },
      ],
    });
  }

  revalidatePath(`/admin/bookings/${id}`);
  revalidatePath("/admin/bookings");
  revalidatePath("/admin");

  // "Record and issue receipt": straight on to the receipt for this payment.
  if (formData.get("issueReceipt") === "1") {
    const group = existingRow.stay_group_id ? "&group=1" : "";
    redirect(`/admin/documents/new?type=receipt&booking=${id}&payment=${inserted.id}${group}`);
  }

  return actionSuccess("Payment recorded", {
    detail:
      balance > 0
        ? `${formatMoney(balance, currency)} still outstanding.`
        : "This booking is paid in full.",
  });
}

/**
 * Permanently delete a booking. A reason is required and the deletion is
 * written to the activity log first, with enough detail to know afterwards
 * what was removed, why, and by whom. A booking that still has payments
 * recorded cannot be deleted: removing it would silently erase income from
 * the reports, so those payments must be removed deliberately first.
 */
export async function deleteBooking(formData: FormData): Promise<void> {
  const admin = await requireAdmin();

  const id = String(formData.get("id") ?? "");
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 300);
  if (!id) return;

  const back = (msg: string): never =>
    redirect(`/admin/bookings/${id}?statusError=${encodeURIComponent(msg)}`);

  if (reason.length < 5) back("Please give a reason (at least a few words) before deleting a booking.");

  const db = supabaseAdmin();
  const { data } = await db.from("bookings").select("*").eq("id", id).maybeSingle();
  const booking = data as Booking | null;
  if (!booking) redirect("/admin/bookings");

  const { count } = await db
    .from("booking_payments")
    .select("id", { count: "exact", head: true })
    .eq("booking_id", id);
  if ((count ?? 0) > 0) {
    back(
      "This booking has payments recorded. Remove them first (under Payments received) so the income reports stay correct, then delete the booking.",
    );
  }

  const detail = [
    `Reason: ${reason}`,
    `${booking.apartment_name_snapshot}, ${formatDate(booking.check_in)} to ${formatDate(booking.check_out)}`,
    `Guest: ${booking.guest_name_snapshot}`,
    `Total ${formatMoney(booking.total_snapshot, booking.currency)}`,
    `Status ${booking.booking_status}, source ${booking.source}`,
    `Deleted by ${admin.fullName ?? admin.email}`,
  ].join(" · ");

  // Log first: if this fails the booking stays, so nothing vanishes unrecorded.
  const { error: logError } = await db.from("activity_log").insert({
    kind: "booking_deleted",
    title: `Booking ${booking.booking_reference} (${booking.guest_name_snapshot}) deleted`,
    detail,
    entity_type: "booking",
    entity_id: null,
  });
  if (logError) back(`Could not record the deletion, so nothing was deleted: ${logError.message}`);

  const { error } = await db.from("bookings").delete().eq("id", id);
  if (error) back(`Could not delete the booking: ${error.message}`);

  revalidatePath("/admin/bookings");
  revalidatePath("/admin/calendar");
  revalidatePath("/admin");
  redirect("/admin/bookings?deleted=1");
}

/** Remove a payment entered by mistake; the booking's totals follow. */
export async function deletePayment(formData: FormData): Promise<void> {
  await requireAdmin();

  const paymentId = String(formData.get("paymentId") ?? "");
  const bookingId = String(formData.get("bookingId") ?? "");
  if (!paymentId) return;

  await supabaseAdmin().from("booking_payments").delete().eq("id", paymentId);

  revalidatePath(`/admin/bookings/${bookingId}`);
  revalidatePath("/admin/bookings");
  revalidatePath("/admin");
}

/** Manual override for cases the derived status cannot express, e.g. a refund. */
export async function setPaymentStatus(formData: FormData): Promise<void> {
  await requireAdmin();

  const id = String(formData.get("id") ?? "");
  const status = z
    .enum(["unpaid", "deposit_required", "partially_paid", "paid", "refunded"])
    .safeParse(formData.get("paymentStatus"));

  if (!id || !status.success) return;

  await supabaseAdmin()
    .from("bookings")
    .update({ payment_status: status.data })
    .eq("id", id);

  revalidatePath(`/admin/bookings/${id}`);
  revalidatePath("/admin/bookings");
}

// =====================================================================
// Blocked dates
// =====================================================================
export async function createBlock(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireAdmin();

  const start = String(formData.get("startDate") ?? "");
  const end = String(formData.get("endDate") ?? "");

  if (!start || !end || end <= start) {
    return actionError("The end date must be after the start date.", {
      endDate: "Must be after the start date",
    });
  }

  const reason = z
    .enum(["maintenance", "owner_stay", "private_event", "other"])
    .safeParse(formData.get("reason"));

  // "Entire property" fans out to one block per apartment, so each one still
  // gets checked against its own bookings.
  const apartmentIds = formData.getAll("apartmentIds").map(String).filter(Boolean);
  if (apartmentIds.length === 0) {
    return actionError("Choose at least one accommodation to block.");
  }

  const db = supabaseAdmin();
  const conflicts: string[] = [];
  let created = 0;

  for (const apartmentId of apartmentIds) {
    const { error } = await db.from("blocked_dates").insert({
      apartment_id: apartmentId,
      start_date: start,
      end_date: end,
      reason: reason.success ? reason.data : "other",
      source: "admin",
      note: textField(formData.get("note")),
    });

    if (error) {
      const { data } = await db
        .from("apartments")
        .select("name")
        .eq("id", apartmentId)
        .maybeSingle();
      conflicts.push(`${data?.name ?? "Accommodation"}: ${error.message}`);
    } else {
      created += 1;
    }
  }

  revalidatePath("/admin/calendar");
  revalidatePath("/accommodation", "layout");

  if (conflicts.length > 0 && created === 0) {
    return actionError(conflicts.join(" "));
  }
  if (conflicts.length > 0) {
    return actionSuccess(`Blocked ${created} of ${apartmentIds.length}`, {
      detail: conflicts.join(" "),
    });
  }

  return actionSuccess(
    created === 1 ? "Dates blocked" : `Dates blocked for ${created} apartments`,
  );
}

export async function deleteBlock(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = String(formData.get("id") ?? "");
  if (!id) return;

  await supabaseAdmin().from("blocked_dates").delete().eq("id", id);

  revalidatePath("/admin/calendar");
  revalidatePath("/accommodation", "layout");
}

// =====================================================================
// Housekeeping
// =====================================================================
export async function setHousekeeping(formData: FormData): Promise<void> {
  await requireAdmin();

  const id = String(formData.get("id") ?? "");
  const housekeeping = z
    .enum(["available", "occupied", "cleaning", "ready", "maintenance"])
    .safeParse(formData.get("housekeeping"));

  if (!id || !housekeeping.success) return;

  await supabaseAdmin()
    .from("apartments")
    .update({ housekeeping: housekeeping.data })
    .eq("id", id);

  revalidatePath("/admin");
  revalidatePath("/admin/accommodation");
}

// =====================================================================
// Manual calendar sync
// =====================================================================
export async function syncCalendarsNow(): Promise<void> {
  await requireAdmin();

  const results = await syncAllApartments();
  console.info("[admin] manual calendar sync", results);

  revalidatePath("/admin/calendar");
  revalidatePath("/admin/accommodation");
}

// ---------------------------------------------------------------------
async function upsertGuest(input: {
  name: string;
  email: string | null;
  phone: string | null;
}): Promise<string | null> {
  const db = supabaseAdmin();
  const email = input.email ? input.email.trim().toLowerCase() : null;

  // With an email, that identifies the guest. Without one, a guest with the
  // same name and phone is the same person; otherwise it is a new guest.
  const lookup = email
    ? db.from("guests").select("id").ilike("email", email)
    : input.phone
      ? db.from("guests").select("id").ilike("name", input.name).eq("phone", input.phone)
      : null;
  const { data: existing } = lookup ? await lookup.limit(1).maybeSingle() : { data: null };

  if (existing) return existing.id as string;

  const { data } = await db
    .from("guests")
    .insert({ name: input.name, email, phone: input.phone })
    .select("id")
    .single();

  return (data?.id as string) ?? null;
}
