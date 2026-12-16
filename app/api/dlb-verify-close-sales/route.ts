// app/api/dlb-verify-close-sales/route.ts
import { NextResponse } from "next/server";
import { fetchDlbCloseDrawVerificationData } from "../../lib/dlbDistributorVerify";

export const dynamic = "force-dynamic";
export const preferredRegion = ["bom1", "sin1"];
export const maxDuration = 60;

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const date = (searchParams.get("date") || "").trim();
  const game = (searchParams.get("game") || "").trim() || undefined;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json(
      { ok: false, error: "Invalid or missing 'date' query parameter (YYYY-MM-DD)." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const games = await fetchDlbCloseDrawVerificationData(date, game);
    return NextResponse.json(
      {
        ok: true,
        date,
        fetchedAt: new Date().toISOString(),
        games,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to verify Close Draw Sales against online.dlb.lk.";
    const status = message.startsWith("MISSING_CREDENTIALS:") ? 400 : 502;
    return NextResponse.json(
      { ok: false, error: message },
      { status, headers: { "Cache-Control": "no-store" } }
    );
  }
}
