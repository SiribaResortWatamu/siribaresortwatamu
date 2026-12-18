import { PageHeader, Panel, EmptyState } from "@/components/admin/ui";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { formatDate } from "@/lib/format";
import type { ActivityEntry } from "@/lib/types";

export const metadata = { title: "Deleted bookings" };

export default async function DeletedBookingsPage() {
  const { data } = await supabaseAdmin()
    .from("activity_log")
    .select("*")
    .eq("kind", "booking_deleted")
    .order("created_at", { ascending: false })
    .limit(200);
  const entries = (data as ActivityEntry[]) ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Deletion log"
        subtitle="Every booking deleted from the dashboard, with the reason and who did it."
        back={{ href: "/admin/bookings", label: "Bookings" }}
      />
      <Panel title="Deleted bookings">
        {entries.length === 0 ? (
          <EmptyState title="Nothing deleted" description="Deleted bookings will be listed here." />
        ) : (
          <ol className="divide-y divide-line/70">
            {entries.map((e) => (
              <li key={e.id} className="py-3">
                <p className="text-sm font-medium">{e.title}</p>
                {e.detail && <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">{e.detail}</p>}
                <p className="mt-1 text-[0.7rem] text-ink-muted">{formatDate(e.created_at)}</p>
              </li>
            ))}
          </ol>
        )}
      </Panel>
    </div>
  );
}
