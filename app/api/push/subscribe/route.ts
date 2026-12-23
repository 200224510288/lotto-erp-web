// app/api/push/subscribe/route.ts
import { NextResponse } from "next/server";
import {
  hashEndpoint,
  listPushSubscriptions,
  removePushSubscription,
  savePushSubscription,
} from "../../../lib/adminPushService";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const endpoint = (searchParams.get("endpoint") || "").trim();
  const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || "";

  try {
    const subs = await listPushSubscriptions();
    const isRegistered = endpoint
      ? subs.some((s) => s.id === hashEndpoint(endpoint) || s.endpoint === endpoint)
      : false;
    return NextResponse.json(
      {
        ok: true,
        vapidConfigured: Boolean(vapidPublicKey),
        vapidPublicKey,
        subscriberCount: subs.length,
        isRegistered,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to inspect subscriptions";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      subscription?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
      deviceLabel?: string;
      userEmail?: string;
    };

    const sub = body?.subscription;
    if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) {
      return NextResponse.json(
        { ok: false, error: "Invalid Web Push subscription payload." },
        { status: 400 }
      );
    }

    const saved = await savePushSubscription({
      endpoint: sub.endpoint,
      keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth },
      deviceLabel: body.deviceLabel,
      userEmail: body.userEmail,
    });

    return NextResponse.json({ ok: true, id: saved.id });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to save push subscription";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    let endpoint = (searchParams.get("endpoint") || "").trim();
    if (!endpoint) {
      const body = (await req.json().catch(() => ({}))) as { endpoint?: string };
      endpoint = (body.endpoint || "").trim();
    }
    if (!endpoint) {
      return NextResponse.json({ ok: false, error: "Missing endpoint" }, { status: 400 });
    }
    await removePushSubscription(endpoint);
    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to remove subscription";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
