import { notFound } from "next/navigation";
import { differenceInCalendarDays, parseISO } from "date-fns";
import { z } from "zod";
import { DescriptionList, PageHeader, Panel, Tag } from "@/components/admin/ui";
import { ChannelPaymentForm } from "@/components/admin/payment-forms";
import { deleteLedgerEntry } from "@/app/actions/admin/payments";
import { channelKeyOf } from "@/lib/channel-stays";
import { getSettings } from "@/lib/data/settings";
import { formatDate, formatMoney, humanise } from "@/lib/format";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { BlockedDate, LedgerPayment } from "@/lib/types";

export const metadata = { title: "Channel payment" };

export default async function ChannelPaymentPage({
  params,
}: {
  params: Promise<{ blockId: string }>;
}) {
  const { blockId } = await params;
  if (!z.uuid().safeParse(blockId).success) notFound();

  const db = supabaseAdmin();
  const { data } = await db.from("blocked_dates").select("*").eq("id", blockId).maybeSingle();
  const block = data as BlockedDate | null;
  if (!block || (block.source !== "airbnb" && block.source !== "booking_com")) notFound();

  const [{ data: apartment }, settings, { data: paymentRows }] = await Promise.all([
    block.apartment_id
      ? db.from("apartments").select("name").eq("id", block.apartment_id).maybeSingle()
      : Promise.resolve({ data: null }),
    getSettings(),
    db
      .from("booking_payments")
      .select("*")
      .eq("entry_type", "channel")
      .eq("channel_source", block.source)
      .eq("channel_key", channelKeyOf(block))
      .order("paid_on", { ascending: false }),
  ]);

  const payments = (paymentRows as LedgerPayment[]) ?? [];
  const sourceLabel = humanise(block.source);
  const nights = differenceInCalendarDays(parseISO(block.end_date), parseISO(block.start_date));
  const currency = payments[0]?.currency ?? settings?.default_currency ?? "KES";

  // Total received per currency, in case a stay was paid out in two.
  const totals = new Map<string, number>();
  for (const p of payments) {
    const c = p.currency ?? currency;
    totals.set(c, (totals.get(c) ?? 0) + Number(p.amount));
  }

  const back = `/admin/reports/channel/${blockId}`;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${sourceLabel} stay`}
        subtitle={`${(apartment?.name as string | undefined) ?? "Apartment"} · ${formatDate(block.start_date, "d MMM")} → ${formatDate(block.end_date, "d MMM yyyy")}`}
        back={{ href: "/admin/bookings", label: "Bookings" }}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.25fr_1fr] lg:items-start">
        <div className="space-y-6">
          <Panel title="The stay" description="From the synced calendar. The channel shares dates only.">
            <DescriptionList
              items={[
                { label: "Channel", value: sourceLabel },
                { label: "Accommodation", value: (apartment?.name as string | undefined) ?? "—" },
                { label: "Check-in", value: formatDate(block.start_date) },
                { label: "Check-out", value: formatDate(block.end_date) },
                { label: "Nights", value: String(nights) },
                ...(block.note ? [{ label: "Calendar note", value: block.note }] : []),
              ]}
            />
          </Panel>

          <Panel title="Payments received">
            {payments.length === 0 ? (
              <p className="text-sm text-ink-muted">
                Nothing recorded yet. This stay counts as awaiting payout in reports.
              </p>
            ) : (
              <>
                <ul className="divide-y divide-line/70">
                  {payments.map((p) => (
                    <li key={p.id} className="flex items-start justify-between gap-3 py-3 text-sm">
                      <div className="min-w-0">
                        <span className="font-medium">
                          {formatMoney(p.amount, p.currency ?? currency)}
                        </span>
                        <Tag tone="green">Payout</Tag>
                        <span className="block text-xs text-ink-muted">
                          {p.label} · {formatDate(p.paid_on)}
                          {p.reference ? ` · ${p.reference}` : ""}
                        </span>
                        {(p.gross_amount !== null || p.fee_amount !== null) && (
                          <span className="block text-xs text-ink-muted">
                            {p.gross_amount !== null
                              ? `Guest total ${formatMoney(p.gross_amount, p.currency ?? currency)}`
                              : ""}
                            {p.gross_amount !== null && p.fee_amount !== null ? " · " : ""}
                            {p.fee_amount !== null
                              ? `Fee ${formatMoney(p.fee_amount, p.currency ?? currency)}`
                              : ""}
                          </span>
                        )}
                        {p.notes && <span className="block text-xs text-ink-muted">{p.notes}</span>}
                      </div>
                      <form action={deleteLedgerEntry}>
                        <input type="hidden" name="id" value={p.id} />
                        <input type="hidden" name="back" value={back} />
                        <button
                          type="submit"
                          className="text-xs text-ink-muted underline-offset-2 hover:text-[#a3402c] hover:underline"
                        >
                          Remove
                        </button>
                      </form>
                    </li>
                  ))}
                </ul>
                <div className="mt-3 border-t border-line pt-3 text-sm">
                  {[...totals].map(([c, total]) => (
                    <div key={c} className="flex items-baseline justify-between">
                      <span className="text-ink-muted">Total received</span>
                      <span className="font-display font-semibold">{formatMoney(total, c)}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </Panel>
        </div>

        <ChannelPaymentForm
          blockId={block.id}
          sourceLabel={sourceLabel}
          defaultCurrency={currency}
          defaultGuest={payments[0]?.label ?? undefined}
        />
      </div>
    </div>
  );
}
