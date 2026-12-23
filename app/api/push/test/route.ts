// app/api/push/test/route.ts
import { NextResponse } from "next/server";
import { getColomboNowInfo, sendPushToAllSubscribers } from "../../../lib/adminPushService";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const nowInfo = getColomboNowInfo();
    const res = await sendPushToAllSubscribers({
      title: "🔔 LottoAdmin Push Working!",
      body: `Test alert sent at ${nowInfo.timeLabel} (${nowInfo.dateIso}). Ready for DLB sales & confirmation alerts.`,
      url: "/admin-monitor",
      tag: "lottoadmin-test",
    });

    if (res.sent === 0 && res.failed === 0) {
      return NextResponse.json(
        { ok: false, error: "No subscribed devices found yet. Enable notifications first." },
        { status: 400 }
      );
    }

    return NextResponse.json({ ok: true, ...res });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to send test push notification";
    const status = msg.startsWith("MISSING_VAPID_KEYS:") ? 400 : 500;
    return NextResponse.json({ ok: false, error: msg }, { status });
  }
}
