// app/api/dlb-ranges/route.ts
import { NextResponse } from "next/server";
import { fetchDlbPortalStocks } from "../../lib/dlbPortalRanges";

export const dynamic = "force-dynamic";
export const preferredRegion = ["bom1", "sin1"];
export const maxDuration = 30;

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const refresh = searchParams.get("refresh") === "1" || searchParams.get("refresh") === "true";

  try {
    const data = await fetchDlbPortalStocks({ forceRefresh: refresh });
    return NextResponse.json(
      { ok: true, ...data },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to fetch live DLB ranges.";
    const status = message.startsWith("MISSING_CREDENTIALS:") ? 400 : 502;
    return NextResponse.json(
      { ok: false, error: message },
      { status, headers: { "Cache-Control": "no-store" } }
    );
  }
}
