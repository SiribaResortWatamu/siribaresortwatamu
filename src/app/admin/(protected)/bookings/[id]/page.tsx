import { Select } from "@/components/ui/select";
import { notFound } from "next/navigation";
import Link from "next/link";
import { CalendarPlus, Clock, Mail, Phone } from "lucide-react";
import { WhatsAppIcon } from "@/components/icons";
import {
  DescriptionList,
  PageHeader,
  Panel,
  StatusPill,
  Tag,
} from "@/components/admin/ui";
import { BookingEditor, PaymentForm } from "@/components/admin/booking-editors";
import { SubmitButton } from "@/components/admin/form";
import { SourceDocuments } from "@/components/admin/source-documents";
import {
  deleteBooking,
  deletePayment,
  setBookingStatus,
  setPaymentStatus,
} from "@/app/actions/admin/bookings";
import { supabaseAdmin } from "@/lib/supabase/admin";
import {
  formatDate,
  formatDateTime,
  formatMoney,
  humanise,
} from "@/lib/format";
import { telLink, whatsappLink } from "@/lib/whatsapp";
import type { Booking, BookingPayment, Guest } from "@/lib/types";

export const metadata = { title: "Booking" };

export default async function BookingDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string; statusError?: string }>;
}) {
  const { id } = await params;
  const { created, statusError } = await searchParams;
  const db = supabaseAdmin();

  const { data } = await db
    .from("bookings")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  const booking = data as Booking | null;
  if (!booking) notFound();

  const [{ data: guestRow }, { data: historyRows }] = await Promise.all([
    booking.guest_id
      ? db.from("guests").select("*").eq("id", booking.guest_id).maybeSingle()
      : Promise.resolve({ data: null }),
    booking.guest_id
      ? db
          .from("bookings")
          .select(
            "id, booking_reference, check_in, check_out, apartment_name_snapshot, booking_status",
          )
          .eq("guest_id", booking.guest_id)
          .neq("id", booking.id)
          .order("check_in", { ascending: false })
          .limit(5)
      : Promise.resolve({ data: [] }),
  ]);

  const { data: apartmentRows } = await db
    .from("apartments")
    .select("id, name, currency, status")
    .neq("status", "archived")
    .order("display_order")
    .order("name");
  const apartmentChoices = (
    (apartmentRows as { id: string; name: string; currency: string }[]) ?? []
  ).map(({ id, name, currency }) => ({ id, name, currency }));
  // Keep the booking's own room selectable even if it has since been archived.
  if (booking.apartment_id && !apartmentChoices.some((a) => a.id === booking.apartment_id)) {
    apartmentChoices.unshift({
      id: booking.apartment_id,
      name: booking.apartment_name_snapshot,
      currency: booking.currency,
    });
  }

  const guest = guestRow as Guest | null;
  const history = (historyRows as Booking[]) ?? [];

  // Other bookings that are part of the same visit, including this one.
  const linkedStays = booking.stay_group_id
    ? (((
        await db
          .from("bookings")
          .select(
            "id, booking_reference, check_in, check_out, nights, total_snapshot, deposit_required, amount_paid, balance, currency, booking_status",
          )
          .eq("stay_group_id", booking.stay_group_id)
          .order("check_in")
      ).data as Booking[]) ?? [])
    : [];
  const hasLinkedStays = linkedStays.length > 1;
  const activeStays = linkedStays.filter(
    (s) => s.booking_status !== "cancelled",
  );

  // Every payment for this booking, or for the whole visit when stays are linked.
  const paymentBookingIds = hasLinkedStays
    ? linkedStays.map((s) => s.id)
    : [booking.id];
  const payments =
    ((
      await db
        .from("booking_payments")
        .select("*")
        .in("booking_id", paymentBookingIds)
        .order("paid_on", { ascending: false })
        .order("created_at", { ascending: false })
    ).data as BookingPayment[]) ?? [];
  // Whole-visit figures: cancelled stays are left out of every sum.
  const activeIds = new Set(activeStays.map((s) => s.id));
  const sum = (values: number[]) => values.reduce((n, v) => n + Number(v), 0);
  const visitTotal = sum(activeStays.map((s) => s.total_snapshot));
  const visitDepositRequired = sum(activeStays.map((s) => s.deposit_required));
  const visitPaid = sum(activeStays.map((s) => s.amount_paid));
  const visitBalance = sum(activeStays.map((s) => s.balance));
  const visitDepositPaid = sum(
    payments
      .filter((p) => p.kind === "deposit" && activeIds.has(p.booking_id))
      .map((p) => p.amount),
  );
  const refByBooking = new Map(
    (hasLinkedStays ? linkedStays : [booking]).map((s) => [
      s.id,
      s.booking_reference,
    ]),
  );

  const wa = whatsappLink(
    guest?.whatsapp ?? booking.guest_phone_snapshot,
    `Hello ${booking.guest_name_snapshot.split(" ")[0]}, about your booking ${booking.booking_reference} at Siriba Resort Watamu…`,
  );
  const tel = telLink(booking.guest_phone_snapshot);

  const holdExpired =
    booking.hold_expires_at && new Date(booking.hold_expires_at) < new Date();

  return (
    <div className="space-y-6">
      <PageHeader
        title={booking.guest_name_snapshot}
        subtitle={`${booking.apartment_name_snapshot} · ${booking.booking_reference}`}
        back={{ href: "/admin/bookings", label: "Bookings" }}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill status={booking.payment_status} />
            <StatusPill status={booking.booking_status} />
          </div>
        }
      />

      {/* Phones: the three things you do from a booking, one tap away. */}
      {(tel || wa || booking.guest_email_snapshot) && (
        <div className="flex gap-2 lg:hidden [&>a]:flex-1">
          {tel && (
            <a href={tel} className="btn btn-outline btn-sm">
              <Phone size={14} strokeWidth={1.6} />
              Call
            </a>
          )}
          {wa && (
            <a
              href={wa}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-whatsapp btn-sm"
            >
              <WhatsAppIcon size={14} />
              WhatsApp
            </a>
          )}
          {booking.guest_email_snapshot && (
            <a
              href={`mailto:${booking.guest_email_snapshot}`}
              className="btn btn-outline btn-sm"
            >
              <Mail size={14} strokeWidth={1.6} />
              Email
            </a>
          )}
        </div>
      )}

      {statusError && (
        <p
          role="alert"
          className="rounded-xl bg-[#f6dcd6] px-4 py-3.5 text-sm text-[#a3402c]"
        >
          {statusError.slice(0, 300)}
        </p>
      )}

      {created && (
        <p className="rounded-xl bg-[#dff0e4] px-4 py-3.5 text-sm text-[#1f6b3a]">
          Booking created.
        </p>
      )}

      {booking.booking_status === "held" && booking.hold_expires_at && (
        <div
          className={`flex flex-wrap items-center gap-3 rounded-xl px-4 py-3.5 text-sm ${
            holdExpired
              ? "bg-[#fbe1dc] text-[#a3402c]"
              : "bg-terracotta-soft/60 text-terracotta-dark"
          }`}
        >
          <Clock size={16} strokeWidth={1.6} className="shrink-0" />
          <span className="font-medium">
            {holdExpired
              ? "This hold has expired"
              : `Hold expires ${formatDateTime(booking.hold_expires_at)}`}
          </span>
          <span className="opacity-80">
            {holdExpired
              ? "The dates will be released on the next automatic sweep."
              : "Confirm before then to keep the dates."}
          </span>
        </div>
      )}

      {/* Status actions --------------------------------------------------- */}
      <Panel
        title="What next?"
        description="Change the status of this booking."
      >
        <div className="flex flex-wrap gap-2 max-sm:[&>form]:flex-1 max-sm:[&_button]:w-full">
          {booking.booking_status !== "confirmed" &&
            booking.booking_status !== "cancelled" && (
              <StatusAction
                id={booking.id}
                status="confirmed"
                label="Confirm booking"
                variant="primary"
              />
            )}
          {["pending", "held", "confirmed"].includes(
            booking.booking_status,
          ) && (
            <StatusAction
              id={booking.id}
              status="cancelled"
              label="Decline"
              variant="danger"
              confirm="Decline this booking? The dates are released, and the guest is emailed if we have their address."
            />
          )}
          {booking.booking_status === "confirmed" && (
            <>
              <StatusAction
                id={booking.id}
                status="completed"
                label="Mark completed"
              />
              <StatusAction
                id={booking.id}
                status="no_show"
                label="No-show"
                confirm="Mark this booking as a no-show?"
              />
            </>
          )}
          {booking.booking_status === "cancelled" && (
            <StatusAction
              id={booking.id}
              status="pending"
              label="Reinstate as pending"
              confirm="Put this booking back to pending? It will occupy the dates again."
            />
          )}
        </div>

        <details className="mt-5 border-t border-line pt-4">
          <summary className="cursor-pointer py-1 text-sm text-ink-muted">
            Payment status override
          </summary>
          <form
            action={setPaymentStatus}
            className="mt-3 flex flex-wrap items-end gap-2"
          >
            <input type="hidden" name="id" value={booking.id} />
            <div>
              <label className="field-label">Status</label>
              <Select
                name="paymentStatus"
                defaultValue={
                  booking.payment_status === "deposit_required"
                    ? "unpaid"
                    : booking.payment_status
                }
                className="select sm:w-56"
              >
                <option value="unpaid">Unpaid</option>
                <option value="partially_paid">Deposit paid</option>
                <option value="paid">Fully paid</option>
                <option value="refunded">Refunded</option>
              </Select>
            </div>
            <SubmitButton variant="outline">Set</SubmitButton>
            <p className="basis-full text-xs text-ink-muted">
              Payment status is normally worked out from what has been paid. Use
              this for a refund, which cannot be inferred.
            </p>
          </form>
        </details>

        <details className="mt-3 border-t border-line pt-4">
          <summary className="cursor-pointer py-1 text-sm text-[#a3402c]">
            Delete this booking
          </summary>
          <form action={deleteBooking} className="mt-3 space-y-3">
            <input type="hidden" name="id" value={booking.id} />
            <div>
              <label className="field-label" htmlFor="delete-reason">
                Reason for deleting
              </label>
              <textarea
                id="delete-reason"
                name="reason"
                rows={2}
                required
                minLength={5}
                maxLength={300}
                className="textarea"
                placeholder="e.g. Duplicate entry, test booking, entered on the wrong date"
              />
            </div>
            <SubmitButton
              variant="danger"
              confirm="Permanently delete this booking? This cannot be undone. The deletion and your reason are kept in the log."
            >
              Delete booking
            </SubmitButton>
            <p className="text-xs text-ink-muted">
              Deleting removes the booking for good and frees its dates. Prefer{" "}
              <strong>Decline</strong> if the guest simply isn&apos;t coming. A booking with payments
              recorded cannot be deleted until those are removed.
            </p>
          </form>
        </details>
      </Panel>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.25fr_1fr] lg:items-start">
        <div className="contents lg:block lg:space-y-6">
          <Panel
            className="order-4 lg:order-none"
            title="The stay"
            actions={
              booking.booking_status !== "cancelled" && (
                <Link
                  href={`/admin/bookings/new?from=${booking.id}`}
                  className="btn btn-outline btn-sm"
                >
                  <CalendarPlus size={14} strokeWidth={1.6} />
                  Add another stay
                </Link>
              )
            }
          >
            <DescriptionList
              items={[
                { label: "Reference", value: booking.booking_reference },
                {
                  label: "Accommodation",
                  value: booking.apartment_name_snapshot,
                },
                { label: "Check-in", value: formatDate(booking.check_in) },
                { label: "Check-out", value: formatDate(booking.check_out) },
                {
                  label: "Nights",
                  value: `${booking.nights} ${booking.nights === 1 ? "night" : "nights"}`,
                },
                { label: "Guests", value: String(booking.guests_count) },
                { label: "Source", value: humanise(booking.source) },
                { label: "Booked", value: formatDateTime(booking.created_at) },
                ...(booking.confirmed_at
                  ? [
                      {
                        label: "Confirmed",
                        value: formatDateTime(booking.confirmed_at),
                      },
                    ]
                  : []),
                ...(booking.cancelled_at
                  ? [
                      {
                        label: "Declined",
                        value: formatDateTime(booking.cancelled_at),
                      },
                    ]
                  : []),
              ]}
            />
          </Panel>

          {hasLinkedStays && (
            <Panel
              className="order-3 lg:order-none"
              title="Linked stays"
              description={`${booking.guest_name_snapshot}’s visit is split across ${linkedStays.length} bookings.`}
              bodyClassName=""
            >
              <ul className="divide-y divide-line/70">
                {linkedStays.map((stay) => {
                  const isThis = stay.id === booking.id;
                  return (
                    <li
                      key={stay.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm"
                    >
                      <div className="min-w-0">
                        {isThis ? (
                          <span className="font-medium">
                            {stay.booking_reference} (this one)
                          </span>
                        ) : (
                          <Link
                            href={`/admin/bookings/${stay.id}`}
                            className="font-medium transition-colors hover:text-terracotta"
                          >
                            {stay.booking_reference}
                          </Link>
                        )}
                        <span className="block text-xs text-ink-muted">
                          {formatDate(stay.check_in, "d MMM")} →{" "}
                          {formatDate(stay.check_out, "d MMM yyyy")}
                          {" · "}
                          {stay.nights} {stay.nights === 1 ? "night" : "nights"}
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-right tabular-nums">
                          {formatMoney(stay.total_snapshot, stay.currency)}
                          <span className="block text-xs text-ink-muted">
                            Paid {formatMoney(stay.amount_paid, stay.currency)}
                            {Number(stay.balance) > 0
                              ? ` · Balance ${formatMoney(stay.balance, stay.currency)}`
                              : " · Settled"}
                          </span>
                        </span>
                        <StatusPill status={stay.booking_status} />
                      </div>
                    </li>
                  );
                })}
              </ul>
              <div className="border-t border-line bg-sand/40 px-5 py-3 text-sm">
                <div className="flex items-baseline justify-between">
                  <span className="text-ink-muted">
                    Together ({activeStays.reduce((n, s) => n + s.nights, 0)}{" "}
                    nights)
                  </span>
                  <span className="font-display font-semibold">
                    {formatMoney(
                      activeStays.reduce(
                        (n, s) => n + Number(s.total_snapshot),
                        0,
                      ),
                      booking.currency,
                    )}
                  </span>
                </div>
                <div className="mt-1 flex items-baseline justify-between text-xs text-ink-muted">
                  <span>
                    Paid{" "}
                    {formatMoney(
                      activeStays.reduce(
                        (n, s) => n + Number(s.amount_paid),
                        0,
                      ),
                      booking.currency,
                    )}
                  </span>
                  <span>
                    Balance{" "}
                    {formatMoney(
                      activeStays.reduce((n, s) => n + Number(s.balance), 0),
                      booking.currency,
                    )}
                  </span>
                </div>
              </div>
            </Panel>
          )}

          <Panel
            className="order-1 lg:order-none"
            title="Money"
            description="Figures frozen at the time of booking."
          >
            <DescriptionList
              items={[
                {
                  label: "Rate",
                  value: `${formatMoney(booking.rate_snapshot, booking.currency)} / night`,
                },
                ...(booking.cleaning_fee_snapshot > 0
                  ? [
                      {
                        label: "Cleaning fee",
                        value: formatMoney(
                          booking.cleaning_fee_snapshot,
                          booking.currency,
                        ),
                      },
                    ]
                  : []),
                {
                  label: "Total",
                  value: (
                    <span className="font-display text-base font-semibold">
                      {formatMoney(booking.total_snapshot, booking.currency)}
                    </span>
                  ),
                },
                {
                  label: "Deposit required",
                  value: formatMoney(
                    booking.deposit_required,
                    booking.currency,
                  ),
                },
                {
                  label: "Paid",
                  value: formatMoney(booking.amount_paid, booking.currency),
                },
                {
                  label: "Balance",
                  value:
                    booking.balance > 0 ? (
                      <Tag tone="amber">
                        {formatMoney(booking.balance, booking.currency)}
                      </Tag>
                    ) : (
                      <Tag tone="green">Settled</Tag>
                    ),
                },
              ]}
            />

            {hasLinkedStays && (
              <div className="mt-5 border-t border-line pt-4">
                <p className="mb-2 text-xs tracking-[0.06em] text-ink-muted uppercase">
                  Whole visit · {activeStays.length}{" "}
                  {activeStays.length === 1 ? "stay" : "stays"} combined
                </p>
                <DescriptionList
                  items={[
                    {
                      label: "Combined total",
                      value: (
                        <span className="font-display text-base font-semibold">
                          {formatMoney(visitTotal, booking.currency)}
                        </span>
                      ),
                    },
                    {
                      label: "Deposit required",
                      value: formatMoney(
                        visitDepositRequired,
                        booking.currency,
                      ),
                    },
                    {
                      label: "Deposit paid",
                      value: formatMoney(visitDepositPaid, booking.currency),
                    },
                    {
                      label: "Total paid",
                      value: formatMoney(visitPaid, booking.currency),
                    },
                    {
                      label: "Combined balance",
                      value:
                        visitBalance > 0 ? (
                          <Tag tone="amber">
                            {formatMoney(visitBalance, booking.currency)}
                          </Tag>
                        ) : (
                          <Tag tone="green">Settled</Tag>
                        ),
                    },
                  ]}
                />
              </div>
            )}

            <div className="mt-5 border-t border-line pt-4">
              <p className="text-xs tracking-[0.06em] text-ink-muted uppercase">
                Payments received
                {hasLinkedStays ? " · all linked stays" : ""}
              </p>
              {payments.length === 0 ? (
                <p className="mt-2 text-sm text-ink-muted">
                  Nothing received yet.
                </p>
              ) : (
                <ul className="mt-2 divide-y divide-line/70">
                  {payments.map((p) => (
                    <li
                      key={p.id}
                      className="flex items-start justify-between gap-3 py-2.5 text-sm"
                    >
                      <div className="min-w-0">
                        <span className="font-medium">
                          {formatMoney(p.amount, booking.currency)}
                        </span>
                        <Tag tone={p.kind === "deposit" ? "amber" : "green"}>
                          {p.kind === "full"
                            ? "Full payment"
                            : humanise(p.kind)}
                        </Tag>
                        <span className="block text-xs text-ink-muted">
                          {formatDate(p.paid_on)}
                          {p.method ? ` · ${p.method}` : ""}
                          {p.reference ? ` · ${p.reference}` : ""}
                          {hasLinkedStays
                            ? ` · ${refByBooking.get(p.booking_id) ?? ""}`
                            : ""}
                        </span>
                        {p.notes && (
                          <span className="block text-xs text-ink-muted">
                            {p.notes}
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <Link
                          href={`/admin/documents/new?type=receipt&booking=${p.booking_id}&payment=${p.id}${hasLinkedStays ? "&group=1" : ""}`}
                          className="btn btn-outline btn-sm"
                        >
                          Issue receipt
                        </Link>
                        {p.booking_id === booking.id && (
                          <form action={deletePayment}>
                            <input
                              type="hidden"
                              name="paymentId"
                              value={p.id}
                            />
                            <input
                              type="hidden"
                              name="bookingId"
                              value={booking.id}
                            />
                            <button
                              type="submit"
                              className="px-1 py-2 text-xs text-ink-muted underline-offset-2 hover:text-[#a3402c] hover:underline"
                            >
                              Remove
                            </button>
                          </form>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Panel>

          {(booking.special_requests || booking.notes) && (
            <Panel title="Notes" className="order-6 lg:order-none">
              {booking.special_requests && (
                <div>
                  <p className="text-xs tracking-[0.06em] text-ink-muted uppercase">
                    Guest requests
                  </p>
                  <p className="mt-1.5 text-sm leading-relaxed whitespace-pre-line">
                    {booking.special_requests}
                  </p>
                </div>
              )}
              {booking.notes && (
                <div className={booking.special_requests ? "mt-5" : ""}>
                  <p className="text-xs tracking-[0.06em] text-ink-muted uppercase">
                    Internal
                  </p>
                  <p className="mt-1.5 text-sm leading-relaxed whitespace-pre-line text-ink-muted">
                    {booking.notes}
                  </p>
                </div>
              )}
            </Panel>
          )}

          <Panel title="Guest" className="order-5 lg:order-none">
            <DescriptionList
              items={[
                { label: "Name", value: booking.guest_name_snapshot },
                { label: "Email", value: booking.guest_email_snapshot ?? "—" },
                { label: "Phone", value: booking.guest_phone_snapshot ?? "—" },
                ...(guest?.country
                  ? [{ label: "Country", value: guest.country }]
                  : []),
              ]}
            />

            <div className="mt-5 flex flex-wrap gap-2">
              {booking.guest_email_snapshot && (
                <a
                  href={`mailto:${booking.guest_email_snapshot}?subject=${encodeURIComponent(`Your booking ${booking.booking_reference}`)}`}
                  className="btn btn-outline btn-sm"
                >
                  <Mail size={14} strokeWidth={1.6} />
                  Email
                </a>
              )}
              {tel && (
                <a href={tel} className="btn btn-outline btn-sm">
                  <Phone size={14} strokeWidth={1.6} />
                  Call
                </a>
              )}
              {wa && (
                <a
                  href={wa}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-whatsapp btn-sm"
                >
                  <WhatsAppIcon size={14} />
                  WhatsApp
                </a>
              )}
              {guest && (
                <Link
                  href={`/admin/guests/${guest.id}`}
                  className="btn btn-outline btn-sm"
                >
                  Guest profile
                </Link>
              )}
            </div>

            {history.length > 0 && (
              <div className="mt-5 border-t border-line pt-4">
                <p className="text-xs tracking-[0.06em] text-ink-muted uppercase">
                  Previous stays
                </p>
                <ul className="mt-2.5 space-y-2">
                  {history.map((past) => (
                    <li
                      key={past.id}
                      className="flex items-center justify-between gap-3"
                    >
                      <Link
                        href={`/admin/bookings/${past.id}`}
                        className="truncate text-sm transition-colors hover:text-terracotta"
                      >
                        {formatDate(past.check_in, "MMM yyyy")} ·{" "}
                        {past.apartment_name_snapshot}
                      </Link>
                      <StatusPill status={past.booking_status} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Panel>
        </div>

        <div className="contents lg:block lg:space-y-6">
          <div className="order-7 lg:order-none">
            <SourceDocuments
              kind="booking"
              id={booking.id}
              combined={hasLinkedStays}
            />
          </div>
          <div className="order-2 lg:order-none">
            <PaymentForm
              key={`${booking.id}-${booking.amount_paid}`}
              booking={booking}
            />
          </div>
          <div className="order-8 lg:order-none">
            <BookingEditor booking={booking} apartments={apartmentChoices} />
          </div>
        </div>
      </div>
    </div>
  );
}

function StatusAction({
  id,
  status,
  label,
  variant = "outline",
  confirm,
}: {
  id: string;
  status: string;
  label: string;
  variant?: "primary" | "outline" | "danger";
  confirm?: string;
}) {
  return (
    <form action={setBookingStatus}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={status} />
      <SubmitButton variant={variant} confirm={confirm}>
        {label}
      </SubmitButton>
    </form>
  );
}
