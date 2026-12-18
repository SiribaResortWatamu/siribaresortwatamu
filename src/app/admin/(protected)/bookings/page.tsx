import Link from "next/link";
import { differenceInCalendarDays, format, parseISO } from "date-fns";
import { BedDouble, Plus, Search } from "lucide-react";
import {
  EmptyState,
  PageHeader,
  Panel,
  StatusPill,
  Tag,
  Td,
  TableWrap,
  Th,
} from "@/components/admin/ui";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { formatDate, formatMoney, humanise } from "@/lib/format";
import { cn, filterTerm } from "@/lib/utils";
import { channelKeyOf } from "@/lib/channel-stays";
import type { Booking, BlockedDate, LedgerPayment } from "@/lib/types";

export const metadata = { title: "Bookings" };

/**
 * A reservation held on Airbnb or Booking.com.
 *
 * These arrive through the iCal sync and live in `blocked_dates`, not in
 * `bookings` — the feeds carry dates and nothing else, so there is no
 * guest, no price and no reference to store. They are listed here anyway
 * because an owner looking at this page wants to see every occupied night,
 * whichever channel sold it.
 */
interface ChannelStay {
  id: string;
  source: string;
  apartmentName: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  /** Payouts entered by hand, totalled per currency. */
  received: { currency: string; total: number }[];
}

type Row =
  | { kind: "direct"; sortKey: string; booking: Booking }
  | { kind: "channel"; sortKey: string; stay: ChannelStay };

const STATUS_FILTERS = [
  { value: "", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "confirmed", label: "Confirmed" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Declined" },
];

const VIEW_FILTERS = [
  { value: "", label: "Everything" },
  { value: "upcoming", label: "Upcoming" },
  { value: "arrivals", label: "Arriving today" },
  { value: "departures", label: "Leaving today" },
  { value: "owing", label: "Owing money" },
  { value: "channels", label: "Airbnb & Booking.com" },
];

export default async function AdminBookingsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; filter?: string; q?: string; deleted?: string }>;
}) {
  const { status = "", filter = "", q = "", deleted } = await searchParams;
  const today = format(new Date(), "yyyy-MM-dd");

  let query = supabaseAdmin().from("bookings").select("*");

  if (status === "pending") {
    query = query.in("booking_status", ["pending", "held"]);
  } else if (status) {
    query = query.eq("booking_status", status);
  }

  if (filter === "arrivals") query = query.eq("check_in", today);
  if (filter === "departures") query = query.eq("check_out", today);
  if (filter === "upcoming") query = query.gte("check_in", today);
  if (filter === "owing") {
    query = query
      .gt("balance", 0)
      .in("booking_status", ["confirmed", "completed"]);
  }

  if (q.trim()) {
    // Quoted — see filterTerm. A raw term here could inject extra conditions.
    const term = filterTerm(q.trim());
    query = query.or(
      `guest_name_snapshot.ilike.${term},booking_reference.ilike.${term},guest_email_snapshot.ilike.${term}`,
    );
  }

  // Soonest-first reads better when the list is forward-looking.
  const ascending = filter === "upcoming" || filter === "channels";

  const bookings =
    filter === "channels"
      ? []
      : (((await query.order("check_in", { ascending }).limit(200)).data ??
          []) as Booking[]);

  const channelStays = await getChannelStays({ status, filter, q, today });

  const rows: Row[] = [
    ...bookings.map((booking) => ({
      kind: "direct" as const,
      sortKey: booking.check_in,
      booking,
    })),
    ...channelStays.map((stay) => ({
      kind: "channel" as const,
      sortKey: stay.checkIn,
      stay,
    })),
  ].sort((a, b) =>
    ascending
      ? a.sortKey.localeCompare(b.sortKey)
      : b.sortKey.localeCompare(a.sortKey),
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bookings"
        subtitle="Every stay, from every source, in one list."
        actions={
          <>
          <Link href="/admin/bookings/deleted" className="btn btn-outline btn-sm">
            Deletion log
          </Link>
          <Link href="/admin/bookings/new" className="btn btn-primary btn-sm">
            <Plus size={15} strokeWidth={2} />
            New Booking
          </Link>
          </>
        }
      />

      {deleted && (
        <p className="rounded-xl bg-[#dff0e4] px-4 py-3.5 text-sm text-[#1f6b3a]">
          Booking deleted and recorded in the deletion log.
        </p>
      )}

      {/* Filters -------------------------------------------------------- */}
      <div className="space-y-3">
        <FilterRow
          label="Status"
          options={STATUS_FILTERS}
          current={status}
          build={(value) => buildHref({ status: value, filter, q })}
        />
        <FilterRow
          label="View"
          options={VIEW_FILTERS}
          current={filter}
          build={(value) => buildHref({ status, filter: value, q })}
        />

        <form className="flex max-w-md gap-2" action="/admin/bookings">
          {status && <input type="hidden" name="status" value={status} />}
          {filter && <input type="hidden" name="filter" value={filter} />}
          <input
            name="q"
            defaultValue={q}
            className="input"
            placeholder="Search name, email or reference…"
            aria-label="Search bookings"
          />
          <button type="submit" className="btn btn-outline btn-sm shrink-0">
            <Search size={14} strokeWidth={1.75} />
            Search
          </button>
        </form>
      </div>

      <Panel bodyClassName="">
        {rows.length === 0 ? (
          <EmptyState
            icon={<BedDouble size={20} strokeWidth={1.4} />}
            title="No bookings match"
            description={
              q
                ? `Nothing found for “${q}”.`
                : "Bookings from the website, from Airbnb and Booking.com, and any you add yourself, appear here."
            }
            action={
              <Link href="/admin/bookings" className="btn btn-outline btn-sm">
                Clear filters
              </Link>
            }
          />
        ) : (
          <>
            {/* Phones: one card per stay, no sideways scrolling. */}
            <ul className="divide-y divide-line/70 md:hidden">
              {rows.map((row) =>
                row.kind === "channel" ? (
                  <ChannelCard key={row.stay.id} stay={row.stay} />
                ) : (
                  <BookingCard key={row.booking.id} booking={row.booking} />
                ),
              )}
            </ul>
            <div className="bookings-table hidden md:block">
              <TableWrap>
                <thead>
                  <tr>
                    <Th>Reference</Th>
                    <Th>Guest</Th>
                    <Th>Accommodation</Th>
                    <Th>Dates</Th>
                    <Th align="right">Total</Th>
                    <Th align="right">Balance</Th>
                    <Th>Status</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    if (row.kind === "channel") {
                      return <ChannelRow key={row.stay.id} stay={row.stay} />;
                    }

                    const booking = row.booking;

                    return (
                      <tr key={booking.id}>
                        <Td className="whitespace-nowrap">
                          <Link
                            href={`/admin/bookings/${booking.id}`}
                            className="font-medium tabular-nums transition-colors hover:text-terracotta"
                          >
                            {booking.booking_reference}
                          </Link>
                          <span className="block text-xs text-ink-muted">
                            {humanise(booking.source)}
                          </span>
                          {booking.stay_group_id && (
                            <span className="block text-xs text-terracotta-dark">
                              Linked stay
                            </span>
                          )}
                        </Td>
                        <Td>
                          <span className="block font-medium">
                            {booking.guest_name_snapshot}
                          </span>
                          <span className="block truncate text-xs text-ink-muted">
                            {booking.guest_email_snapshot}
                          </span>
                        </Td>
                        <Td className="text-sm">
                          {booking.apartment_name_snapshot}
                        </Td>
                        <Td className="text-sm whitespace-nowrap">
                          {formatDate(booking.check_in, "d MMM")}
                          <span className="mx-1 text-ink-muted">→</span>
                          {formatDate(booking.check_out, "d MMM yyyy")}
                          <span className="block text-xs text-ink-muted">
                            {booking.nights}{" "}
                            {booking.nights === 1 ? "night" : "nights"} ·{" "}
                            {booking.guests_count} pax
                          </span>
                        </Td>
                        <Td align="right" className="text-sm whitespace-nowrap">
                          {formatMoney(
                            booking.total_snapshot,
                            booking.currency,
                            {
                              decimals: false,
                            },
                          )}
                        </Td>
                        <Td align="right" className="whitespace-nowrap">
                          {booking.balance > 0 ? (
                            <Tag tone="amber">
                              {formatMoney(booking.balance, booking.currency, {
                                decimals: false,
                              })}
                            </Tag>
                          ) : (
                            <span className="text-xs text-ink-muted">—</span>
                          )}
                        </Td>
                        <Td>
                          <div className="flex flex-col items-start gap-1">
                            <StatusPill status={booking.booking_status} />
                            <StatusPill status={booking.payment_status} />
                          </div>
                        </Td>
                        <Td align="right">
                          <Link
                            href={`/admin/bookings/${booking.id}`}
                            className="btn btn-outline btn-sm"
                          >
                            Open
                          </Link>
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </TableWrap>
            </div>
          </>
        )}
      </Panel>

      {(bookings.length === 200 || channelStays.length === 200) && (
        <p className="text-xs text-ink-muted">
          Showing the first 200 matches. Narrow the filters or search to see
          more.
        </p>
      )}
    </div>
  );
}

/**
 * Reservations held on a channel, filtered to match the list they join.
 *
 * They are left out whenever a filter asks something a feed cannot answer —
 * a booking status, or an outstanding balance — rather than padding the
 * table with rows of dashes.
 */
async function getChannelStays({
  status,
  filter,
  q,
  today,
}: {
  status: string;
  filter: string;
  q: string;
  today: string;
}): Promise<ChannelStay[]> {
  if (status || filter === "owing") return [];

  let query = supabaseAdmin()
    .from("blocked_dates")
    .select("id, apartment_id, start_date, end_date, source, external_uid")
    .in("source", ["airbnb", "booking_com"]);

  if (filter === "arrivals") query = query.eq("start_date", today);
  if (filter === "departures") query = query.eq("end_date", today);
  if (filter === "upcoming") query = query.gte("start_date", today);

  const { data } = await query.limit(200);
  const blocks = (data ?? []) as BlockedDate[];
  if (blocks.length === 0) return [];

  const { data: apartmentRows } = await supabaseAdmin()
    .from("apartments")
    .select("id, name");

  const names = new Map(
    (apartmentRows ?? []).map((row) => [row.id as string, row.name as string]),
  );

  // Payouts are keyed by the channel's own event id, which survives the sync
  // re-creating a row when its dates change.
  const { data: paymentRows } = await supabaseAdmin()
    .from("booking_payments")
    .select(
      "channel_source, channel_apartment_id, channel_key, amount, currency",
    )
    .eq("entry_type", "channel")
    .in("channel_key", blocks.map(channelKeyOf));
  const received = new Map<string, Map<string, number>>();
  for (const p of (paymentRows ?? []) as Pick<
    LedgerPayment,
    | "channel_source"
    | "channel_apartment_id"
    | "channel_key"
    | "amount"
    | "currency"
  >[]) {
    const key = `${p.channel_source}|${p.channel_apartment_id}|${p.channel_key}`;
    const byCurrency = received.get(key) ?? new Map<string, number>();
    const currency = p.currency ?? "KES";
    byCurrency.set(
      currency,
      (byCurrency.get(currency) ?? 0) + Number(p.amount),
    );
    received.set(key, byCurrency);
  }

  const term = q.trim().toLowerCase();

  return (
    blocks
      .map((block) => ({
        id: block.id,
        received: [
          ...(received.get(
            `${block.source}|${block.apartment_id}|${channelKeyOf(block)}`,
          ) ?? []),
        ].map(([currency, total]) => ({ currency, total })),
        source: block.source,
        apartmentName:
          names.get(block.apartment_id ?? "") ?? "Unknown apartment",
        checkIn: block.start_date,
        checkOut: block.end_date,
        nights: differenceInCalendarDays(
          parseISO(block.end_date),
          parseISO(block.start_date),
        ),
      }))
      // The search box covers guest, email and reference. A feed supplies
      // none of those, so match on the one field it does give us.
      .filter(
        (stay) => !term || stay.apartmentName.toLowerCase().includes(term),
      )
  );
}

/**
 * One channel reservation.
 *
 * The channel shares no guest or price, so those stay blank. Money that
 * has actually been paid out is typed in by staff ("Add payment") and shown
 * here; nothing is guessed in the meantime.
 */
function BookingCard({ booking }: { booking: Booking }) {
  return (
    <li>
      <Link
        href={`/admin/bookings/${booking.id}`}
        className="block space-y-2.5 px-4 py-4 active:bg-sand/60"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate font-medium">
              {booking.guest_name_snapshot}
            </p>
            <p className="text-xs text-ink-muted tabular-nums">
              {booking.booking_reference} · {humanise(booking.source)}
              {booking.stay_group_id && (
                <span className="text-terracotta-dark"> · Linked stay</span>
              )}
            </p>
          </div>
          <StatusPill status={booking.booking_status} />
        </div>
        <p className="text-sm">
          {booking.apartment_name_snapshot}
          <span className="block text-xs text-ink-muted">
            {formatDate(booking.check_in, "d MMM")} →{" "}
            {formatDate(booking.check_out, "d MMM yyyy")} · {booking.nights}{" "}
            {booking.nights === 1 ? "night" : "nights"} · {booking.guests_count}{" "}
            pax
          </span>
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-medium tabular-nums">
            {formatMoney(booking.total_snapshot, booking.currency, {
              decimals: false,
            })}
          </span>
          <span className="flex items-center gap-2">
            {booking.balance > 0 && (
              <Tag tone="amber">
                {formatMoney(booking.balance, booking.currency, {
                  decimals: false,
                })}{" "}
                due
              </Tag>
            )}
            <StatusPill status={booking.payment_status} />
          </span>
        </div>
      </Link>
    </li>
  );
}

function ChannelCard({ stay }: { stay: ChannelStay }) {
  return (
    <li className="space-y-2.5 bg-sand/40 px-4 py-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">{humanise(stay.source)}</p>
          <p className="text-xs text-ink-muted">
            Synced reservation · guest not shared
          </p>
        </div>
        <Tag tone="ocean">Reserved</Tag>
      </div>
      <p className="text-sm">
        {stay.apartmentName}
        <span className="block text-xs text-ink-muted">
          {formatDate(stay.checkIn, "d MMM")} →{" "}
          {formatDate(stay.checkOut, "d MMM yyyy")} · {stay.nights}{" "}
          {stay.nights === 1 ? "night" : "nights"}
        </span>
      </p>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm">
          {stay.received.length === 0 ? (
            <span className="text-xs text-ink-muted">Awaiting payout</span>
          ) : (
            stay.received.map((r) => (
              <span key={r.currency} className="block font-medium tabular-nums">
                {formatMoney(r.total, r.currency, { decimals: false })} received
              </span>
            ))
          )}
        </span>
        <Link
          href={`/admin/reports/channel/${stay.id}`}
          className="btn btn-outline btn-sm shrink-0"
        >
          {stay.received.length > 0 ? "Payments" : "Add payment"}
        </Link>
      </div>
    </li>
  );
}

function ChannelRow({ stay }: { stay: ChannelStay }) {
  return (
    <tr className="bg-sand/40">
      <Td className="whitespace-nowrap">
        <span className="font-medium">{humanise(stay.source)}</span>
        <span className="block text-xs text-ink-muted">Synced reservation</span>
      </Td>
      <Td>
        <span className="text-sm text-ink-muted">
          Not shared by the channel
        </span>
      </Td>
      <Td className="text-sm">{stay.apartmentName}</Td>
      <Td className="text-sm whitespace-nowrap">
        {formatDate(stay.checkIn, "d MMM")}
        <span className="mx-1 text-ink-muted">→</span>
        {formatDate(stay.checkOut, "d MMM yyyy")}
        <span className="block text-xs text-ink-muted">
          {stay.nights} {stay.nights === 1 ? "night" : "nights"}
        </span>
      </Td>
      <Td align="right" className="text-xs text-ink-muted">
        —
      </Td>
      <Td align="right" className="text-xs whitespace-nowrap text-ink-muted">
        {stay.received.length === 0
          ? "—"
          : stay.received.map((r) => (
              <span key={r.currency} className="block text-ink">
                {formatMoney(r.total, r.currency, { decimals: false })} received
              </span>
            ))}
      </Td>
      <Td>
        <div className="flex flex-col items-start gap-1">
          <Tag tone="ocean">Reserved</Tag>
          {stay.received.length > 0 ? (
            <Tag tone="green">Payout recorded</Tag>
          ) : (
            <span className="text-xs text-ink-muted">Awaiting payout</span>
          )}
        </div>
      </Td>
      <Td align="right">
        <Link
          href={`/admin/reports/channel/${stay.id}`}
          className="btn btn-outline btn-sm"
        >
          {stay.received.length > 0 ? "Payments" : "Add payment"}
        </Link>
      </Td>
    </tr>
  );
}

function FilterRow({
  label,
  options,
  current,
  build,
}: {
  label: string;
  options: { value: string; label: string }[];
  current: string;
  build: (value: string) => string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-14 shrink-0 text-[0.7rem] tracking-[0.08em] text-ink-muted uppercase">
        {label}
      </span>
      {options.map((option) => (
        <Link
          key={option.value || "all"}
          href={build(option.value)}
          className={cn(
            "pill border transition-colors",
            current === option.value
              ? "border-ocean bg-ocean text-white"
              : "border-line bg-white text-ink-muted hover:border-ink hover:text-ink",
          )}
        >
          {option.label}
        </Link>
      ))}
    </div>
  );
}

function buildHref(params: Record<string, string>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }
  const query = search.toString();
  return query ? `/admin/bookings?${query}` : "/admin/bookings";
}
