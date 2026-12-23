"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useCallback, useEffect, useState } from "react";
import {
  Bell,
  BellOff,
  CheckCircle2,
  AlertTriangle,
  Clock,
  RefreshCw,
  Send,
  Smartphone,
  ExternalLink,
  Copy,
  Check,
  ArrowLeft,
  ShieldCheck,
} from "lucide-react";
import { useAuth } from "../lib/AuthProvider";
import type { AdminMonitorSnapshot } from "../lib/adminPushService";

function getColomboTodayIsoClient(): string {
  const colombo = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  const y = colombo.getUTCFullYear();
  const m = String(colombo.getUTCMonth() + 1).padStart(2, "0");
  const d = String(colombo.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export default function AdminMonitorPage() {
  const router = useRouter();
  const { user, loading } = useAuth();

  const [selectedDate, setSelectedDate] = useState<string>(() => getColomboTodayIsoClient());
  const [snapshot, setSnapshot] = useState<AdminMonitorSnapshot | null>(null);
  const [isFetchingStatus, setIsFetchingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [autoPoll, setAutoPoll] = useState(false);

  // PWA & Push Notification state
  const [isIos, setIsIos] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [pushSupported, setPushSupported] = useState(false);
  const [vapidPublicKey, setVapidPublicKey] = useState<string>(
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || ""
  );
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [subscriberCount, setSubscriberCount] = useState<number>(0);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMessage, setPushMessage] = useState<string | null>(null);
  const [pushError, setPushError] = useState<string | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [showCronInfo, setShowCronInfo] = useState(false);

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login?redirect=/admin-monitor");
    }
  }, [loading, user, router]);

  const refreshPushState = useCallback(async () => {
    if (typeof window === "undefined") return;
    const ua = navigator.userAgent || "";
    const iosDetected = /iPad|iPhone|iPod/.test(ua);
    const standaloneDetected =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    setIsIos(iosDetected);
    setIsStandalone(standaloneDetected);

    const hasApis =
      "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    setPushSupported(hasApis);

    let endpoint = "";
    if (hasApis) {
      try {
        const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
        const existingSub = await reg.pushManager.getSubscription();
        if (existingSub) {
          endpoint = existingSub.endpoint;
        }
      } catch (err) {
        console.warn("SW registration note:", err);
      }
    }

    try {
      const res = await fetch(
        `/api/push/subscribe${endpoint ? `?endpoint=${encodeURIComponent(endpoint)}` : ""}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (res.ok && data.ok) {
        if (data.vapidPublicKey) setVapidPublicKey(data.vapidPublicKey);
        setSubscriberCount(Number(data.subscriberCount ?? 0));
        setIsSubscribed(Boolean(endpoint && data.isRegistered));
      }
    } catch {
      // ignore initial check error
    }
  }, []);

  const loadMonitorStatus = useCallback(
    async (opts?: { notify?: boolean; forceAlert?: boolean }) => {
      if (!selectedDate) return;
      setIsFetchingStatus(true);
      setStatusError(null);
      try {
        const q = new URLSearchParams({ date: selectedDate });
        if (opts?.notify) q.set("notify", "1");
        if (opts?.forceAlert) q.set("forceAlert", "1");

        const res = await fetch(`/api/admin-monitor/status?${q.toString()}`, {
          cache: "no-store",
        });
        const data = await res.json();
        if (!res.ok || !data?.ok) {
          throw new Error(data?.error || `HTTP ${res.status}`);
        }
        setSnapshot(data.snapshot);
        if (opts?.notify && Array.isArray(data.notificationsSent)) {
          if (data.notificationsSent.length > 0) {
            setPushMessage(
              `Sent ${data.pushResult?.sent ?? 0} push alert(s): ${data.notificationsSent[0]}`
            );
          } else {
            setPushMessage("Checked DLB status — no new notification needed.");
          }
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Failed to load DLB monitor status.";
        setStatusError(msg);
      } finally {
        setIsFetchingStatus(false);
      }
    },
    [selectedDate]
  );

  useEffect(() => {
    if (!loading && user) {
      void refreshPushState();
      void loadMonitorStatus();
    }
  }, [loading, user, refreshPushState, loadMonitorStatus]);

  useEffect(() => {
    if (!autoPoll || !user) return;
    const id = setInterval(() => {
      void loadMonitorStatus({ notify: true });
    }, 60 * 1000);
    return () => clearInterval(id);
  }, [autoPoll, user, loadMonitorStatus]);

  async function handleEnablePush() {
    setPushBusy(true);
    setPushError(null);
    setPushMessage(null);
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        throw new Error(
          isIos && !isStandalone
            ? "On iPhone, first tap Share → Add to Home Screen, then open LottoAdmin from your Home Screen."
            : "Push notifications are not supported in this browser."
        );
      }

      const key = vapidPublicKey.trim();
      if (!key) {
        throw new Error("VAPID public key is not configured on the server yet.");
      }

      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        throw new Error(
          "Notification permission was denied. Enable notifications for LottoAdmin in iPhone Settings → Notifications."
        );
      }

      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;

      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        const appServerKey = urlBase64ToUint8Array(key);
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: appServerKey.buffer as ArrayBuffer,
        });
      }

      const subJson = sub.toJSON();
      const label = isIos
        ? "iPhone PWA"
        : /Android/i.test(navigator.userAgent)
          ? "Android PWA"
          : "Desktop Browser";

      const saveRes = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subscription: subJson,
          deviceLabel: label,
          userEmail: user?.email || "",
        }),
      });
      const saveData = await saveRes.json();
      if (!saveRes.ok || !saveData.ok) {
        throw new Error(saveData.error || "Failed to save device subscription.");
      }

      setIsSubscribed(true);
      setPushMessage("Push notifications enabled for this device!");
      await refreshPushState();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Could not enable push notifications.";
      setPushError(msg);
    } finally {
      setPushBusy(false);
    }
  }

  async function handleDisablePush() {
    setPushBusy(true);
    setPushError(null);
    setPushMessage(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        });
        await sub.unsubscribe().catch(() => {});
      }
      setIsSubscribed(false);
      setPushMessage("Notifications disabled on this device.");
      await refreshPushState();
    } catch (err: unknown) {
      setPushError(err instanceof Error ? err.message : "Failed to unsubscribe.");
    } finally {
      setPushBusy(false);
    }
  }

  async function handleSendTestPush() {
    setPushBusy(true);
    setPushError(null);
    setPushMessage(null);
    try {
      const res = await fetch("/api/push/test", { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to send test push.");
      }
      setPushMessage(`Test push sent to ${data.sent} device(s)! Check your notification banner.`);
    } catch (err: unknown) {
      setPushError(err instanceof Error ? err.message : "Failed to send test push.");
    } finally {
      setPushBusy(false);
    }
  }

  function handleCopyCronUrl() {
    const origin = typeof window !== "undefined" ? window.location.origin : "https://lottolokka.vercel.app";
    const url = `${origin}/api/admin-monitor/status?notify=1`;
    void navigator.clipboard.writeText(url);
    setCopiedWebhook(true);
    setTimeout(() => setCopiedWebhook(false), 2000);
  }

  if (loading || !user) return null;

  const webhookOrigin =
    typeof window !== "undefined" ? window.location.origin : "https://lottolokka.vercel.app";

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 pb-10">
      {/* Top Sticky Header */}
      <header className="sticky top-0 z-20 bg-slate-900/95 backdrop-blur border-b border-slate-800 px-4 py-3">
        <div className="max-w-xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Link
              href="/"
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
              title="Back to Home"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <h1 className="text-sm font-bold text-white flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span>LottoAdmin Monitor</span>
              </h1>
              <p className="text-[11px] text-slate-400">
                DLB Sales Entry &amp; Confirmation Times
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadMonitorStatus({ notify: false })}
            disabled={isFetchingStatus}
            className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isFetchingStatus ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      <div className="max-w-xl mx-auto px-4 pt-4 space-y-4">
        {/* iPhone 14 Home Screen Install Guide (only shown in Safari tab before installing) */}
        {isIos && !isStandalone && (
          <section className="rounded-2xl border border-amber-500/40 bg-amber-950/40 p-4 space-y-2">
            <div className="flex items-center gap-2 text-amber-300 font-bold text-xs">
              <Smartphone className="w-4 h-4 shrink-0" />
              <span>Install on iPhone 14 Home Screen for Push Notifications</span>
            </div>
            <p className="text-xs text-amber-100/90 leading-relaxed">
              Apple iOS only allows push notifications when opened from your Home Screen:
            </p>
            <ol className="text-xs text-amber-100 space-y-1 list-decimal pl-5">
              <li>
                Tap the <b>Share</b> icon (square with ↑ arrow) at the bottom of Safari.
              </li>
              <li>
                Scroll down and tap <b>Add to Home Screen</b> → <b>Add</b>.
              </li>
              <li>
                Open <b>LottoAdmin</b> from your iPhone Home Screen and tap{" "}
                <b>Enable Push Notifications</b> below.
              </li>
            </ol>
          </section>
        )}

        {/* Push Notification Controls Card */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {isSubscribed ? (
                <Bell className="w-4 h-4 text-emerald-400" />
              ) : (
                <BellOff className="w-4 h-4 text-slate-400" />
              )}
              <div>
                <div className="text-xs font-bold text-white">
                  iPhone / Device Push Notifications
                </div>
                <div className="text-[11px] text-slate-400">
                  {isSubscribed
                    ? `Active on this device • ${subscriberCount} subscribed device(s)`
                    : `${subscriberCount} subscribed device(s) • Not enabled on this device`}
                </div>
              </div>
            </div>

            {isStandalone && (
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-semibold">
                App Mode
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {!isSubscribed ? (
              <button
                type="button"
                onClick={() => void handleEnablePush()}
                disabled={pushBusy || (!pushSupported && isIos && !isStandalone)}
                className="flex-1 min-w-[160px] px-3 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>{pushBusy ? "Enabling..." : "Enable Push Notifications"}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void handleSendTestPush()}
                  disabled={pushBusy}
                  className="flex-1 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send Test Push</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDisablePush()}
                  disabled={pushBusy}
                  className="px-3 py-2 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
                >
                  Turn Off
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => void loadMonitorStatus({ notify: true, forceAlert: true })}
              disabled={isFetchingStatus || subscriberCount === 0}
              className="px-3 py-2 rounded-xl border border-sky-500/40 bg-sky-500/15 hover:bg-sky-500/25 disabled:opacity-40 text-sky-200 text-xs font-semibold cursor-pointer"
              title="Run live check & push summary notification now"
            >
              Check &amp; Push Now
            </button>
          </div>

          {pushMessage && (
            <div className="rounded-lg bg-emerald-950/60 border border-emerald-500/30 px-3 py-2 text-[11px] text-emerald-200">
              {pushMessage}
            </div>
          )}
          {pushError && (
            <div className="rounded-lg bg-red-950/60 border border-red-500/30 px-3 py-2 text-[11px] text-red-200">
              {pushError}
            </div>
          )}
        </section>

        {/* Date & Auto-Poll Bar */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-400">Draw Date:</span>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-white"
            />
          </div>

          <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={autoPoll}
              onChange={(e) => setAutoPoll(e.target.checked)}
              className="h-3.5 w-3.5 accent-emerald-500"
            />
            <span>Auto-check every 60s</span>
          </label>
        </section>

        {statusError && (
          <div className="rounded-xl border border-red-500/40 bg-red-950/50 p-3 text-xs text-red-200">
            {statusError}
          </div>
        )}

        {/* Overall Status Summary */}
        {snapshot && (
          <>
            <section className="grid grid-cols-2 gap-3">
              {/* Automation Entered Check */}
              <div
                className={`rounded-2xl border p-3.5 space-y-1 ${
                  snapshot.allSalesEntered
                    ? "border-emerald-500/40 bg-emerald-950/30"
                    : "border-amber-500/40 bg-amber-950/30"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-300">
                    DLB Sales Entry
                  </span>
                  {snapshot.allSalesEntered ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-400" />
                  )}
                </div>
                <div className="text-base font-extrabold text-white">
                  {snapshot.allSalesEntered
                    ? "All Entered ✓"
                    : `${snapshot.totalRemainingQty.toLocaleString()} Left`}
                </div>
                <div className="text-[11px] text-slate-300">
                  {snapshot.fullyEnteredCount}/{snapshot.totalGames} games at 0 remaining
                </div>
              </div>

              {/* Draw Confirmations */}
              <div
                className={`rounded-2xl border p-3.5 space-y-1 ${
                  snapshot.allConfirmed
                    ? "border-emerald-500/40 bg-emerald-950/30"
                    : "border-sky-500/40 bg-sky-950/30"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-300">
                    Draw Confirmations
                  </span>
                  <Clock className="w-4 h-4 text-sky-400" />
                </div>
                <div className="text-base font-extrabold text-white">
                  {snapshot.confirmedCount} / {snapshot.totalGames} Confirmed
                </div>
                <div className="text-[11px] text-slate-300">
                  Sold {snapshot.totalSoldQty.toLocaleString()} / Ord{" "}
                  {snapshot.totalOrderedQty.toLocaleString()}
                </div>
              </div>
            </section>

            {/* Per-Lottery Cards */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Lotteries ({snapshot.games.length})
                </h2>
                <span className="text-[10px] text-slate-500">
                  Updated {new Date(snapshot.fetchedAt).toLocaleTimeString()}
                </span>
              </div>

              {snapshot.games.length === 0 ? (
                <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 text-center text-xs text-slate-400">
                  No draw status entries found on online.dlb.lk for {snapshot.date}.
                </div>
              ) : (
                snapshot.games.map((g) => (
                  <div
                    key={g.gameId}
                    className={`rounded-2xl border p-3.5 space-y-2 ${
                      g.stockErrors.length > 0 || g.remainingAvailableQty > 0
                        ? "border-amber-500/40 bg-slate-900"
                        : g.isConfirmed
                          ? "border-slate-800 bg-slate-900"
                          : "border-sky-500/30 bg-slate-900"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-extrabold text-white">{g.gameId}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              g.isConfirmed
                                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                                : "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                            }`}
                          >
                            {g.dlbStatus}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {g.gameDescription}
                        </div>
                      </div>

                      <a
                        href={`https://online.dlb.lk/ReportGenerator/DistributorStock/${g.gameId};${snapshot.date}`}
                        target="_blank"
                        rel="noreferrer"
                        className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 text-[10px] font-semibold inline-flex items-center gap-1 shrink-0"
                      >
                        <span>PDF</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    </div>

                    {/* Confirmation Time Row */}
                    <div className="flex items-center justify-between rounded-xl bg-slate-950/70 px-3 py-2 text-xs">
                      <span className="text-slate-400 flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-sky-400" />
                        <span>Confirmed Time</span>
                      </span>
                      <span className="font-mono font-bold text-white">
                        {g.confirmedTime || "Waiting…"}
                      </span>
                    </div>

                    {/* Quantities & Automation Leftover Check */}
                    <div className="grid grid-cols-4 gap-1.5 text-center text-[11px]">
                      <div className="rounded-lg bg-slate-800/70 py-1.5">
                        <div className="text-[9px] text-slate-400">Ordered</div>
                        <div className="font-bold text-white">{g.ordered}</div>
                      </div>
                      <div className="rounded-lg bg-slate-800/70 py-1.5">
                        <div className="text-[9px] text-slate-400">Sold</div>
                        <div className="font-bold text-sky-300">{g.sold}</div>
                      </div>
                      <div className="rounded-lg bg-slate-800/70 py-1.5">
                        <div className="text-[9px] text-slate-400">Unsold</div>
                        <div className="font-bold text-purple-300">{g.unsold}</div>
                      </div>
                      <div
                        className={`rounded-lg py-1.5 ${
                          g.remainingAvailableQty === 0
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-red-500/20 text-red-300"
                        }`}
                      >
                        <div className="text-[9px] opacity-80">Left on DLB</div>
                        <div className="font-extrabold">
                          {g.remainingAvailableQty === 0
                            ? "0 ✓"
                            : `${g.remainingAvailableQty} ⚠`}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[10px] text-slate-400 pt-0.5">
                      <span>
                        Sales Excel: {g.hasSalesFile ? "✓ Uploaded" : "✗ Missing"} • Return Excel:{" "}
                        {g.hasReturnFile ? "✓ Uploaded" : "✗ Missing"}
                      </span>
                      {g.confirmedUser && <span>By {g.confirmedUser}</span>}
                    </div>

                    {g.stockErrors.length > 0 && (
                      <div className="rounded-lg bg-red-950/60 border border-red-500/30 px-2.5 py-1.5 text-[11px] text-red-200">
                        Stock Error: {g.stockErrors.join(", ")}
                      </div>
                    )}
                  </div>
                ))
              )}
            </section>
          </>
        )}

        {/* Automatic Background Trigger Guide */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-2">
          <button
            type="button"
            onClick={() => setShowCronInfo((v) => !v)}
            className="w-full flex items-center justify-between text-xs font-bold text-slate-200 cursor-pointer"
          >
            <span>Automatic Background Alerts (Even When App Is Closed)</span>
            <span className="text-slate-400">{showCronInfo ? "Hide" : "Show"}</span>
          </button>

          {showCronInfo && (
            <div className="space-y-2 pt-1 text-[11px] text-slate-300 leading-relaxed">
              <p>
                To get push alerts automatically even when Safari/app is closed, ping this URL every
                5 minutes (using free <b>cron-job.org</b>) or call it at the end of Power Automate:
              </p>
              <div className="flex items-center gap-2 rounded-lg bg-slate-950 border border-slate-800 p-2">
                <code className="flex-1 text-[10px] text-sky-300 break-all">
                  {webhookOrigin}/api/admin-monitor/status?notify=1
                </code>
                <button
                  type="button"
                  onClick={handleCopyCronUrl}
                  className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-white text-[10px] inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {copiedWebhook ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedWebhook ? "Copied" : "Copy"}</span>
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
