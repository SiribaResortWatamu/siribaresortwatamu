import { NextResponse, type NextRequest } from "next/server";
import { getAdminAccess } from "@/lib/auth";
import { getLedger, ledgerToCsv } from "@/lib/reports";

export const dynamic = "force-dynamic";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** The filtered payments list as a CSV, for an accountant or a spreadsheet. */
export async function GET(request: NextRequest) {
  const access = await getAdminAccess();
  if (access.status !== "admin") {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const p = request.nextUrl.searchParams;
  const date = (v: string | null) => (v && ISO.test(v) ? v : undefined);

  const rows = await getLedger({
    from: date(p.get("from")),
    to: date(p.get("to")),
    method: p.get("method") || undefined,
    apartment: p.get("apartment") || undefined,
    source: p.get("source") || undefined,
    kind: p.get("kind") || undefined,
    q: p.get("q") || undefined,
  });

  const name = `payments-${date(p.get("from")) ?? "start"}-to-${date(p.get("to")) ?? "today"}.csv`;
  return new NextResponse(`\uFEFF${ledgerToCsv(rows)}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
