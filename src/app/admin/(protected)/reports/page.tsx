import { Select } from "@/components/ui/select";
import Link from "next/link";
import { addMonths, endOfMonth, format, startOfMonth } from "date-fns";
import { Download, Plus } from "lucide-react";
import {
  EmptyState,
  PageHeader,
  Panel,
  StatCard,
  Tag,
  Td,
  TableWrap,
  Th,
} from "@/components/admin/ui";
import {
  KIND_OPTIONS,
  getLedger,
  getOutstanding,
  monthlyIncome,
  totalsByCurrency,
  type ReportFilters,
  type ReportRow,
} from "@/lib/reports";
import { PAYMENT_METHODS } from "@/lib/channel-stays";
import { deleteLedgerEntry } from "@/app/actions/admin/payments";
import { formatDate, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata = { title: "Reports" };

type Params = {
  view?: string;
  range?: string;
  from?: string;
  to?: string;
  method?: string;
  apartment?: string;
  source?: string;
  kind?: string;
  q?: string;
  by?: string;
};

const VIEWS = [
  { value: "payments", label: "Payments" },
  { value: "monthly", label: "Monthly income" },
  { value: "outstanding", label: "Outstanding" },
];

const RANGES = [
  { value: "month", label: "This month" },
  { value: "last", label: "Last month" },
  { value: "year", label: "This year" },
  { value: "all", label: "All time" },
];

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Dates for a preset, or the custom ones typed in. */
function resolveRange(p: Params, now: Date): { from?: string; to?: string; range: string } {
  const fmt = (d: Date) => format(d, "yyyy-MM-dd");
  if ((p.from && ISO.test(p.from)) || (p.to && ISO.test(p.to))) {
    return {
      from: p.from && ISO.test(p.from) ? p.from : undefined,
      to: p.to && ISO.test(p.to) ? p.to : undefined,
      range: "custom",
    };
  }
  switch (p.range) {
    case "all":
      return { range: "all" };
    case "last": {
      const last = addMonths(now, -1);
      return { from: fmt(startOfMonth(last)), to: fmt(endOfMonth(last)), range: "last" };
    }
    case "year":
      return { from: `${now.getFullYear()}-01-01`, to: `${now.getFullYear()}-12-31`, range: "year" };
    default:
      return { from: fmt(startOfMonth(now)), to: fmt(endOfMonth(now)), range: "month" };
  }
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const params = await searchParams;
  const now = new Date();
  const view = VIEWS.some((v) => v.value === params.view) ? params.view! : "payments";
  const { from, to, range } = resolveRange(params, now);

  const filters: ReportFilters = {
    from,
    to,
    method: params.method || undefined,
    apartment: params.apartment || undefined,
    source: params.source || undefined,
    kind: params.kind || undefined,
    q: params.q || undefined,
  };

  // The dropdowns offer what exists in the period, whatever else is filtered.
  const periodRows = await getLedger({ from, to });
  const rows = view === "outstanding" ? [] : await getLedger(filters);

  const apartments = [...new Set(periodRows.map((r) => r.apartment).filter((a) => a !== "—"))].sort();
  const sources = [...new Set(periodRows.map((r) => r.source).filter((s) => s !== "—"))].sort();
  const methods = [
    ...new Set([...PAYMENT_METHODS, ...periodRows.map((r) => r.method).filter(Boolean)]),
  ].sort();

  const keep = { ...params, view };
  const href = (patch: Record<string, string | undefined>) => {
    const search = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...keep, ...patch })) if (v) search.set(k, v);
    return `/admin/reports?${search.toString()}`;
  };
  const exportQuery = new URLSearchParams(
    Object.entries({ ...filters }).filter(([, v]) => v) as [string, string][],
  ).toString();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports"
        subtitle="Every payment received, from bookings, Airbnb and Booking.com, and other income."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/admin/reports/income/new" className="btn btn-outline btn-sm">
              <Plus size={14} strokeWidth={1.8} />
              Record other income
            </Link>
            {view === "payments" && (
              <a
                href={`/admin/reports/export${exportQuery ? `?${exportQuery}` : ""}`}
                className="btn btn-outline btn-sm"
              >
                <Download size={14} strokeWidth={1.8} />
                Export CSV
              </a>
            )}
          </div>
        }
      />

      <div className="flex flex-wrap gap-2 border-b border-line pb-3">
        {VIEWS.map((v) => (
          <Link
            key={v.value}
            href={href({ view: v.value })}
            className={cn(
              "pill border transition-colors",
              view === v.value
                ? "border-ocean bg-ocean text-white"
                : "border-line bg-white text-ink-muted hover:border-ink hover:text-ink",
            )}
          >
            {v.label}
          </Link>
        ))}
      </div>

      {view !== "outstanding" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-14 shrink-0 text-[0.7rem] tracking-[0.08em] text-ink-muted uppercase">
              Period
            </span>
            {RANGES.map((r) => (
              <Link
                key={r.value}
                href={href({ range: r.value, from: undefined, to: undefined })}
                className={cn(
                  "pill border transition-colors",
                  range === r.value
                    ? "border-ocean bg-ocean text-white"
                    : "border-line bg-white text-ink-muted hover:border-ink hover:text-ink",
                )}
              >
                {r.label}
              </Link>
            ))}
          </div>

          <form action="/admin/reports" className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
            <input type="hidden" name="view" value={view} />
            {params.by && <input type="hidden" name="by" value={params.by} />}
            <label className="text-xs text-ink-muted">
              From
              <input type="date" name="from" defaultValue={from ?? ""} className="input mt-1" />
            </label>
            <label className="text-xs text-ink-muted">
              To
              <input type="date" name="to" defaultValue={to ?? ""} className="input mt-1" />
            </label>
            <label className="text-xs text-ink-muted">
              Method
              <Select name="method" defaultValue={params.method ?? ""} className="select mt-1">
                <option value="">All</option>
                {methods.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </Select>
            </label>
            <label className="text-xs text-ink-muted">
              Accommodation
              <Select name="apartment" defaultValue={params.apartment ?? ""} className="select mt-1">
                <option value="">All</option>
                {apartments.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </Select>
            </label>
            <label className="text-xs text-ink-muted">
              Source
              <Select name="source" defaultValue={params.source ?? ""} className="select mt-1">
                <option value="">All</option>
                {sources.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </Select>
            </label>
            <label className="text-xs text-ink-muted">
              Type
              <Select name="kind" defaultValue={params.kind ?? ""} className="select mt-1">
                <option value="">All</option>
                {KIND_OPTIONS.map((k) => (
                  <option key={k.value} value={k.value}>
                    {k.label}
                  </option>
                ))}
              </Select>
            </label>
            <label className="text-xs text-ink-muted sm:col-span-2 lg:col-span-3">
              Search
              <input
                name="q"
                defaultValue={params.q ?? ""}
                className="input mt-1"
                placeholder="Guest, reference, notes…"
              />
            </label>
            <div className="flex items-end gap-2">
              <button type="submit" className="btn btn-primary btn-sm">
                Apply
              </button>
              <Link href={href({ method: undefined, apartment: undefined, source: undefined, kind: undefined, q: undefined, from: undefined, to: undefined, range: "month" })} className="btn btn-outline btn-sm">
                Reset
              </Link>
            </div>
          </form>
        </div>
      )}

      {view === "payments" && <PaymentsView rows={rows} />}
      {view === "monthly" && <MonthlyView rows={rows} by={params.by === "method" ? "method" : "apartment"} href={href} />}
      {view === "outstanding" && <OutstandingView today={format(now, "yyyy-MM-dd")} />}
    </div>
  );
}

// =====================================================================
function PaymentsView({ rows }: { rows: ReportRow[] }) {
  const totals = totalsByCurrency(rows);

  if (rows.length === 0) {
    return (
      <Panel>
        <EmptyState
          title="No payments in this period"
          description="Record a payment on a booking, add a payout to an Airbnb stay, or record other income."
        />
      </Panel>
    );
  }

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[...totals].map(([currency, total]) => (
          <StatCard
            key={currency}
            label={`Received · ${currency}`}
            value={formatMoney(total, currency)}
            hint={`${rows.filter((r) => r.currency === currency).length} payments`}
          />
        ))}
      </div>

      <Panel bodyClassName="">
        <TableWrap>
          <thead>
            <tr>
              <Th>Date</Th>
              <Th>Who</Th>
              <Th>Reference</Th>
              <Th>Accommodation</Th>
              <Th>Type</Th>
              <Th>Method</Th>
              <Th align="right">Received</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <Td className="text-sm whitespace-nowrap">{formatDate(r.date)}</Td>
                <Td>
                  <span className="block font-medium">{r.who}</span>
                  <span className="block text-xs text-ink-muted">{r.source}</span>
                </Td>
                <Td className="text-sm whitespace-nowrap">
                  {r.bookingId ? (
                    <Link
                      href={`/admin/bookings/${r.bookingId}`}
                      className="tabular-nums hover:text-terracotta"
                    >
                      {r.ref}
                    </Link>
                  ) : (
                    r.ref
                  )}
                  {r.reference && (
                    <span className="block text-xs text-ink-muted">{r.reference}</span>
                  )}
                </Td>
                <Td className="text-sm">{r.apartment}</Td>
                <Td>
                  <Tag tone={r.kindKey === "deposit" ? "amber" : r.entryType === "booking" ? "green" : "ocean"}>
                    {r.kind}
                  </Tag>
                </Td>
                <Td className="text-sm">{r.method || "—"}</Td>
                <Td align="right" className="text-sm whitespace-nowrap">
                  <span className="font-medium tabular-nums">
                    {formatMoney(r.amount, r.currency)}
                  </span>
                  {(r.gross !== null || r.fee !== null) && (
                    <span className="block text-xs text-ink-muted">
                      {r.gross !== null ? `Guest total ${formatMoney(r.gross, r.currency)}` : ""}
                      {r.gross !== null && r.fee !== null ? " · " : ""}
                      {r.fee !== null ? `Fee ${formatMoney(r.fee, r.currency)}` : ""}
                    </span>
                  )}
                </Td>
                <Td align="right" className="text-xs">
                  {r.entryType === "booking" ? null : (
                    <form action={deleteLedgerEntry}>
                      <input type="hidden" name="id" value={r.id} />
                      <input type="hidden" name="back" value="/admin/reports" />
                      <button
                        type="submit"
                        className="text-ink-muted underline-offset-2 hover:text-[#a3402c] hover:underline"
                      >
                        Remove
                      </button>
                    </form>
                  )}
                </Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      </Panel>
    </>
  );
}

// =====================================================================
function MonthlyView({
  rows,
  by,
  href,
}: {
  rows: ReportRow[];
  by: "apartment" | "method";
  href: (patch: Record<string, string | undefined>) => string;
}) {
  const tables = monthlyIncome(rows, by);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-14 shrink-0 text-[0.7rem] tracking-[0.08em] text-ink-muted uppercase">
          Split by
        </span>
        {(
          [
            ["apartment", "Accommodation"],
            ["method", "Method"],
          ] as const
        ).map(([value, label]) => (
          <Link
            key={value}
            href={href({ by: value })}
            className={cn(
              "pill border transition-colors",
              by === value
                ? "border-ocean bg-ocean text-white"
                : "border-line bg-white text-ink-muted hover:border-ink hover:text-ink",
            )}
          >
            {label}
          </Link>
        ))}
      </div>

      {tables.length === 0 && (
        <Panel>
          <EmptyState title="No income in this period" />
        </Panel>
      )}

      {tables.map((t) => (
        <Panel
          key={t.currency}
          title={`Income in ${t.currency}`}
          description="Net amounts received. Channel fees are shown for reference only."
          bodyClassName=""
        >
          <TableWrap>
            <thead>
              <tr>
                <Th>Month</Th>
                {t.columns.map((c) => (
                  <Th key={c} align="right">
                    {c}
                  </Th>
                ))}
                <Th align="right">Channel fees</Th>
                <Th align="right">Total</Th>
              </tr>
            </thead>
            <tbody>
              {t.months.map((m) => (
                <tr key={m.month}>
                  <Td className="font-medium whitespace-nowrap">
                    {formatDate(`${m.month}-01`, "MMMM yyyy")}
                    <span className="block text-xs font-normal text-ink-muted">
                      {m.count} {m.count === 1 ? "payment" : "payments"}
                    </span>
                  </Td>
                  {t.columns.map((c) => (
                    <Td key={c} align="right" className="text-sm whitespace-nowrap tabular-nums">
                      {m.byColumn[c] ? formatMoney(m.byColumn[c], t.currency, { decimals: false }) : "—"}
                    </Td>
                  ))}
                  <Td align="right" className="text-sm whitespace-nowrap text-ink-muted tabular-nums">
                    {m.fees ? formatMoney(m.fees, t.currency, { decimals: false }) : "—"}
                  </Td>
                  <Td align="right" className="font-medium whitespace-nowrap tabular-nums">
                    {formatMoney(m.total, t.currency, { decimals: false })}
                  </Td>
                </tr>
              ))}
              <tr className="bg-sand/50 font-medium">
                <Td>Total</Td>
                {t.columns.map((c) => (
                  <Td key={c} align="right" className="text-sm whitespace-nowrap tabular-nums">
                    {formatMoney(t.totals.byColumn[c] ?? 0, t.currency, { decimals: false })}
                  </Td>
                ))}
                <Td align="right" className="text-sm whitespace-nowrap tabular-nums">
                  {t.totals.fees ? formatMoney(t.totals.fees, t.currency, { decimals: false }) : "—"}
                </Td>
                <Td align="right" className="whitespace-nowrap tabular-nums">
                  {formatMoney(t.totals.total, t.currency, { decimals: false })}
                </Td>
              </tr>
            </tbody>
          </TableWrap>
        </Panel>
      ))}
    </>
  );
}

// =====================================================================
async function OutstandingView({ today }: { today: string }) {
  const { owing, awaiting } = await getOutstanding(today);

  const totals = new Map<string, number>();
  for (const g of owing) totals.set(g.currency, (totals.get(g.currency) ?? 0) + g.owed);

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[...totals].map(([currency, total]) => (
          <StatCard
            key={currency}
            label={`Owed · ${currency}`}
            value={formatMoney(total, currency)}
            hint="Confirmed and completed bookings"
            tone="attention"
          />
        ))}
        <StatCard
          label="Awaiting payout"
          value={awaiting.length}
          hint="Airbnb / Booking.com stays with no payout recorded"
        />
      </div>

      <Panel title="Balances owed" bodyClassName="">
        {owing.length === 0 ? (
          <EmptyState title="Nothing owed" description="Every confirmed booking is paid in full." />
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <Th>Guest</Th>
                <Th>Bookings</Th>
                <Th align="right">Owes</Th>
              </tr>
            </thead>
            <tbody>
              {owing.map((g) => (
                <tr key={`${g.guestId ?? g.guest}|${g.currency}`}>
                  <Td className="font-medium">
                    {g.guestId ? (
                      <Link href={`/admin/guests/${g.guestId}`} className="hover:text-terracotta">
                        {g.guest}
                      </Link>
                    ) : (
                      g.guest
                    )}
                  </Td>
                  <Td className="text-sm">
                    {g.bookings.map((b) => (
                      <Link
                        key={b.id}
                        href={`/admin/bookings/${b.id}`}
                        className="mr-3 inline-block tabular-nums hover:text-terracotta"
                      >
                        {b.reference}
                        <span className="ml-1 text-xs text-ink-muted">
                          {formatMoney(b.balance, g.currency, { decimals: false })}
                        </span>
                      </Link>
                    ))}
                  </Td>
                  <Td align="right" className="font-medium whitespace-nowrap tabular-nums">
                    <Tag tone="amber">{formatMoney(g.owed, g.currency, { decimals: false })}</Tag>
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Panel>

      <Panel
        title="Awaiting payout"
        description="Synced stays that have started and have no payout entered yet."
        bodyClassName=""
      >
        {awaiting.length === 0 ? (
          <EmptyState title="All caught up" description="Every started channel stay has a payout recorded." />
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <Th>Channel</Th>
                <Th>Accommodation</Th>
                <Th>Dates</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {awaiting.map((s) => (
                <tr key={s.blockId}>
                  <Td className="font-medium">{s.source}</Td>
                  <Td className="text-sm">{s.apartment}</Td>
                  <Td className="text-sm whitespace-nowrap">
                    {formatDate(s.start, "d MMM")} → {formatDate(s.end, "d MMM yyyy")}
                  </Td>
                  <Td align="right">
                    <Link href={`/admin/reports/channel/${s.blockId}`} className="btn btn-outline btn-sm">
                      Add payment
                    </Link>
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Panel>
    </>
  );
}
