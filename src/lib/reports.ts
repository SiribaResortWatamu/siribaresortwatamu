import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { channelKeyOf } from "@/lib/channel-stays";
import { humanise } from "@/lib/format";
import type { BlockedDate, Booking, LedgerPayment } from "@/lib/types";

/**
 * Reporting over the payment ledger.
 *
 * Every row is money actually received, in the currency it was received in.
 * Currencies are never added together. Income for a channel stay is the net
 * payout; the guest total and channel fee are carried alongside so gross,
 * fee and net can be reconciled.
 */

export interface ReportFilters {
  from?: string;
  to?: string;
  method?: string;
  apartment?: string;
  source?: string;
  kind?: string;
  q?: string;
}

export interface ReportRow {
  id: string;
  date: string;
  kindKey: string;
  kind: string;
  method: string;
  reference: string;
  amount: number;
  gross: number | null;
  fee: number | null;
  currency: string;
  /** Guest, or what the income was for. */
  who: string;
  /** Booking reference, or the channel / category. */
  ref: string;
  bookingId: string | null;
  apartment: string;
  source: string;
  entryType: LedgerPayment["entry_type"];
  notes: string;
}

const KIND_LABELS: Record<string, string> = {
  deposit: "Deposit",
  balance: "Balance",
  full: "Full payment",
  payout: "Channel payout",
  other: "Other income",
};

export const KIND_OPTIONS = Object.entries(KIND_LABELS).map(([value, label]) => ({
  value,
  label,
}));

export async function getLedger(filters: ReportFilters): Promise<ReportRow[]> {
  const db = supabaseAdmin();

  let query = db.from("booking_payments").select("*");
  if (filters.from) query = query.gte("paid_on", filters.from);
  if (filters.to) query = query.lte("paid_on", filters.to);
  const { data } = await query
    .order("paid_on", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(5000);
  const payments = (data as LedgerPayment[]) ?? [];

  const bookingIds = [...new Set(payments.map((p) => p.booking_id).filter(Boolean))] as string[];
  const bookings = new Map<string, Booking>();
  // Chunked: a long id list would overflow the request URL.
  for (let i = 0; i < bookingIds.length; i += 150) {
    const { data: rows } = await db
      .from("bookings")
      .select(
        "id, booking_reference, guest_name_snapshot, apartment_name_snapshot, source, currency",
      )
      .in("id", bookingIds.slice(i, i + 150));
    for (const b of (rows as Booking[]) ?? []) bookings.set(b.id, b);
  }

  const rows: ReportRow[] = payments.map((p) => {
    const booking = p.booking_id ? bookings.get(p.booking_id) : undefined;
    const base = {
      id: p.id,
      date: p.paid_on,
      kindKey: p.kind,
      kind: KIND_LABELS[p.kind] ?? humanise(p.kind),
      method: p.method ?? "",
      reference: p.reference ?? "",
      amount: Number(p.amount),
      gross: p.gross_amount == null ? null : Number(p.gross_amount),
      fee: p.fee_amount == null ? null : Number(p.fee_amount),
      bookingId: p.booking_id,
      entryType: p.entry_type,
      notes: p.notes ?? "",
    };

    if (p.entry_type === "channel") {
      return {
        ...base,
        currency: p.currency ?? "KES",
        who: p.label ?? "—",
        ref: humanise(p.channel_source),
        apartment: p.apartment_name ?? "—",
        source: humanise(p.channel_source),
      };
    }
    if (p.entry_type === "other") {
      return {
        ...base,
        currency: p.currency ?? "KES",
        who: p.label ?? "—",
        ref: p.category ?? "Other income",
        apartment: "—",
        source: "Other income",
      };
    }
    return {
      ...base,
      currency: booking?.currency ?? p.currency ?? "KES",
      who: booking?.guest_name_snapshot ?? "—",
      ref: booking?.booking_reference ?? "—",
      apartment: booking?.apartment_name_snapshot ?? "—",
      source: booking ? humanise(booking.source) : "—",
    };
  });

  const term = filters.q?.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (!filters.method || r.method === filters.method) &&
      (!filters.apartment || r.apartment === filters.apartment) &&
      (!filters.source || r.source === filters.source) &&
      (!filters.kind || r.kindKey === filters.kind) &&
      (!term ||
        [r.who, r.ref, r.reference, r.notes, r.apartment].some((v) =>
          v.toLowerCase().includes(term),
        )),
  );
}

/** Totals per currency. */
export function totalsByCurrency(rows: ReportRow[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const r of rows) totals.set(r.currency, (totals.get(r.currency) ?? 0) + r.amount);
  return totals;
}

// ---------------------------------------------------------------------
// Monthly income
// ---------------------------------------------------------------------
export interface MonthlyTable {
  currency: string;
  columns: string[];
  months: {
    month: string;
    count: number;
    byColumn: Record<string, number>;
    total: number;
    fees: number;
  }[];
  totals: { byColumn: Record<string, number>; total: number; fees: number };
}

export function monthlyIncome(rows: ReportRow[], by: "apartment" | "method"): MonthlyTable[] {
  const currencies = [...new Set(rows.map((r) => r.currency))].sort();

  return currencies.map((currency) => {
    const mine = rows.filter((r) => r.currency === currency);
    const label = (r: ReportRow) => (by === "apartment" ? r.apartment : r.method) || "Not stated";
    const columns = [...new Set(mine.map(label))].sort();

    const byMonth = new Map<string, MonthlyTable["months"][number]>();
    for (const r of mine) {
      const month = r.date.slice(0, 7);
      const entry = byMonth.get(month) ?? { month, count: 0, byColumn: {}, total: 0, fees: 0 };
      entry.count += 1;
      entry.total += r.amount;
      entry.fees += r.fee ?? 0;
      entry.byColumn[label(r)] = (entry.byColumn[label(r)] ?? 0) + r.amount;
      byMonth.set(month, entry);
    }

    const months = [...byMonth.values()].sort((a, b) => b.month.localeCompare(a.month));
    const totals = { byColumn: {} as Record<string, number>, total: 0, fees: 0 };
    for (const m of months) {
      totals.total += m.total;
      totals.fees += m.fees;
      for (const [c, v] of Object.entries(m.byColumn)) {
        totals.byColumn[c] = (totals.byColumn[c] ?? 0) + v;
      }
    }
    return { currency, columns, months, totals };
  });
}

// ---------------------------------------------------------------------
// Outstanding
// ---------------------------------------------------------------------
export interface OwingGuest {
  guest: string;
  guestId: string | null;
  currency: string;
  owed: number;
  bookings: { id: string; reference: string; apartment: string; checkIn: string; balance: number }[];
}

export interface AwaitingPayout {
  blockId: string;
  source: string;
  apartment: string;
  start: string;
  end: string;
}

export async function getOutstanding(today: string): Promise<{
  owing: OwingGuest[];
  awaiting: AwaitingPayout[];
}> {
  const db = supabaseAdmin();

  const { data } = await db
    .from("bookings")
    .select(
      "id, booking_reference, guest_id, guest_name_snapshot, apartment_name_snapshot, check_in, balance, currency",
    )
    .gt("balance", 0)
    .in("booking_status", ["confirmed", "completed"])
    .order("check_in");

  const guests = new Map<string, OwingGuest>();
  for (const b of (data as Booking[]) ?? []) {
    const key = `${b.guest_id ?? b.guest_name_snapshot}|${b.currency}`;
    const entry = guests.get(key) ?? {
      guest: b.guest_name_snapshot,
      guestId: b.guest_id,
      currency: b.currency,
      owed: 0,
      bookings: [],
    };
    entry.owed += Number(b.balance);
    entry.bookings.push({
      id: b.id,
      reference: b.booking_reference,
      apartment: b.apartment_name_snapshot,
      checkIn: b.check_in,
      balance: Number(b.balance),
    });
    guests.set(key, entry);
  }

  // Channel stays that have started with no payout entered yet.
  const { data: blockRows } = await db
    .from("blocked_dates")
    .select("*")
    .in("source", ["airbnb", "booking_com"])
    .lte("start_date", today)
    .order("start_date", { ascending: false })
    .limit(300);
  const blocks = (blockRows as BlockedDate[]) ?? [];

  let awaiting: AwaitingPayout[] = [];
  if (blocks.length > 0) {
    const { data: paid } = await db
      .from("booking_payments")
      .select("channel_source, channel_apartment_id, channel_key")
      .eq("entry_type", "channel")
      .in("channel_key", blocks.map(channelKeyOf));
    const paidKeys = new Set(
      (paid ?? []).map(
        (p) => `${p.channel_source}|${p.channel_apartment_id}|${p.channel_key}`,
      ),
    );
    const { data: apartments } = await db.from("apartments").select("id, name");
    const names = new Map((apartments ?? []).map((a) => [a.id as string, a.name as string]));

    awaiting = blocks
      .filter((b) => !paidKeys.has(`${b.source}|${b.apartment_id}|${channelKeyOf(b)}`))
      .map((b) => ({
        blockId: b.id,
        source: humanise(b.source),
        apartment: names.get(b.apartment_id ?? "") ?? "Unknown apartment",
        start: b.start_date,
        end: b.end_date,
      }));
  }

  return {
    owing: [...guests.values()].sort((a, b) => b.owed - a.owed),
    awaiting,
  };
}

// ---------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------
function csvCell(value: string | number | null): string {
  const text = value === null ? "" : String(value);
  // Spreadsheet formula injection: a cell that starts with one of these is
  // run as a formula when the file is opened, so it is defused.
  const safe = /^[=+\-@\t\r]/.test(text) && Number.isNaN(Number(text)) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function ledgerToCsv(rows: ReportRow[]): string {
  const header = [
    "Date",
    "Type",
    "Who",
    "Reference",
    "Accommodation",
    "Source",
    "Method",
    "Payment reference",
    "Currency",
    "Net amount received",
    "Guest total",
    "Channel fee",
    "Notes",
  ];
  const lines = rows.map((r) =>
    [
      r.date,
      r.kind,
      r.who,
      r.ref,
      r.apartment,
      r.source,
      r.method,
      r.reference,
      r.currency,
      r.amount.toFixed(2),
      r.gross === null ? "" : r.gross.toFixed(2),
      r.fee === null ? "" : r.fee.toFixed(2),
      r.notes,
    ]
      .map(csvCell)
      .join(","),
  );
  return [header.map(csvCell).join(","), ...lines].join("\r\n");
}
