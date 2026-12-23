// app/api/admin-monitor/status/route.ts
import { NextResponse } from "next/server";
import {
  buildAdminMonitorSnapshot,
  evaluateAndNotifyAdminMonitor,
  getColomboNowInfo,
} from "../../../lib/adminPushService";

export const dynamic = "force-dynamic";
export const preferredRegion = ["bom1", "sin1"];
export const maxDuration = 30;

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const dateParam = (searchParams.get("date") || "").trim();
  const dateIso = /^\d{4}-\d{2}-\d{2}$/.test(dateParam)
    ? dateParam
    : getColomboNowInfo().dateIso;
  const shouldNotify = searchParams.get("notify") === "1" || searchParams.get("notify") === "true";
  const forceAlert = searchParams.get("forceAlert") === "1" || searchParams.get("forceAlert") === "true";

  try {
    if (shouldNotify) {
      const result = await evaluateAndNotifyAdminMonitor(dateIso, { forceAlert });
      return NextResponse.json(
        { ok: true, ...result },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    const snapshot = await buildAdminMonitorSnapshot(dateIso);
    return NextResponse.json(
      { ok: true, snapshot, notificationsSent: [], pushResult: null },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to fetch admin monitor status";
    const status = msg.startsWith("MISSING_") ? 400 : 502;
    return NextResponse.json(
      { ok: false, error: msg },
      { status, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      date?: string;
      forceAlert?: boolean;
      customMessage?: string;
    };
    const dateIso =
      body.date && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
        ? body.date
        : getColomboNowInfo().dateIso;

    const result = await evaluateAndNotifyAdminMonitor(dateIso, {
      forceAlert: body.forceAlert ?? true,
      customMessage: body.customMessage,
    });

    return NextResponse.json(
      { ok: true, ...result },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to trigger admin monitor alert";
    const status = msg.startsWith("MISSING_") ? 400 : 502;
    return NextResponse.json(
      { ok: false, error: msg },
      { status, headers: { "Cache-Control": "no-store" } }
    );
  }
}
