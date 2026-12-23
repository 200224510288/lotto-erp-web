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
  ChevronLeft,
  X,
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

function formatTimeOnly(raw: string | null): string {
  if (!raw) return "Pending";
  // Extract time part like "05:40:50 PM" from "22/12/2026 05:40:50 PM"
  const m = raw.match(/(\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM))/i);
  return m ? m[1] : raw;
}

function formatDateBadge(raw: string | null): string {
  if (!raw) return "";
  const m = raw.match(/^(\d{2}\/\d{2}\/\d{4})/);
  return m ? m[1] : "";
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

  // Compact Push State & Sheet
  const [isIos, setIsIos] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [pushSupported, setPushSupported] = useState(false);
  const [vapidPublicKey, setVapidPublicKey] = useState<string>(
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || ""
  );
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [subscriberCount, setSubscriberCount] = useState<number>(0);
  const [pushBusy, setPushBusy] = useState(false);
  const [toastMsg, setToastMsg] = useState<{ text: string; type: "ok" | "err" } | null>(null);
  const [showPushSheet, setShowPushSheet] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const showToast = useCallback((text: string, type: "ok" | "err" = "ok") => {
    setToastMsg({ text, type });
    setTimeout(() => {
      setToastMsg((prev) => (prev?.text === text ? null : prev));
    }, 3200);
  }, []);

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
        if (existingSub) endpoint = existingSub.endpoint;
      } catch {
        // ignore SW registration note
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
            showToast(`Push sent (${data.pushResult?.sent ?? 0} device)`, "ok");
          } else {
            showToast("All up to date — no new alert needed", "ok");
          }
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Failed to load status.";
        setStatusError(msg);
      } finally {
        setIsFetchingStatus(false);
      }
    },
    [selectedDate, showToast]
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
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        throw new Error(
          isIos && !isStandalone
            ? "Add to Home Screen in Safari first."
            : "Push not supported in this browser."
        );
      }

      const key = vapidPublicKey.trim();
      if (!key) throw new Error("VAPID public key missing on server.");

      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        throw new Error("Permission denied in iOS Settings.");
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

      const label = isIos
        ? "iPhone PWA"
        : /Android/i.test(navigator.userAgent)
          ? "Android PWA"
          : "Desktop";

      const saveRes = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subscription: sub.toJSON(),
          deviceLabel: label,
          userEmail: user?.email || "",
        }),
      });
      const saveData = await saveRes.json();
      if (!saveRes.ok || !saveData.ok) {
        throw new Error(saveData.error || "Failed to save device.");
      }

      setIsSubscribed(true);
      showToast("Alerts enabled on this device", "ok");
      await refreshPushState();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Failed to enable push.", "err");
    } finally {
      setPushBusy(false);
    }
  }

  async function handleDisablePush() {
    setPushBusy(true);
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
      setShowPushSheet(false);
      showToast("Alerts turned off", "ok");
      await refreshPushState();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Failed to unsubscribe.", "err");
    } finally {
      setPushBusy(false);
    }
  }

  async function handleSendTestPush() {
    setPushBusy(true);
    try {
      const res = await fetch("/api/push/test", { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Failed to send test.");
      setShowPushSheet(false);
      showToast(`Test alert sent (${data.sent})`, "ok");
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Test push failed.", "err");
    } finally {
      setPushBusy(false);
    }
  }

  function handleCopyCronUrl() {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "https://lottolokka.vercel.app";
    void navigator.clipboard.writeText(`${origin}/api/admin-monitor/status?notify=1`);
    setCopiedWebhook(true);
    setTimeout(() => setCopiedWebhook(false), 2000);
  }

  if (loading || !user) return null;

  const webhookOrigin =
    typeof window !== "undefined" ? window.location.origin : "https://lottolokka.vercel.app";

  return (
    <main className="min-h-screen bg-[#F2F2F7] text-slate-900 pb-[max(2rem,env(safe-area-inset-bottom))]">
      {/* Native iOS Light Navigation Bar with Safe-Area Top Padding */}
      <header className="sticky top-0 z-20 bg-white/90 backdrop-blur-md border-b border-slate-200/80 pt-[max(0.65rem,env(safe-area-inset-top))] pb-2.5 px-4">
        <div className="max-w-lg mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Link
              href="/"
              className="w-8 h-8 rounded-full bg-slate-100 active:bg-slate-200 flex items-center justify-center text-slate-700 shrink-0"
              aria-label="Back"
            >
              <ChevronLeft className="w-4 h-4" />
            </Link>
            <h1 className="text-[16px] font-bold tracking-tight text-slate-900 truncate">
              LottoAdmin
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Compact Push Bell Pill */}
            {!isSubscribed && pushSupported ? (
              <button
                type="button"
                onClick={() => void handleEnablePush()}
                disabled={pushBusy}
                className="h-8 px-2.5 rounded-full bg-emerald-600 active:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1 shadow-2xs cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>{pushBusy ? "..." : "Alerts"}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowPushSheet(true)}
                className={`h-8 px-2.5 rounded-full border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                  isSubscribed
                    ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                    : "bg-slate-100 border-slate-200 text-slate-600"
                }`}
                title="Notification Settings"
              >
                {isSubscribed ? (
                  <Bell className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <BellOff className="w-3.5 h-3.5 text-slate-500" />
                )}
                <span>{isSubscribed ? "On" : "Alerts"}</span>
              </button>
            )}

            {/* Minimal Refresh Button */}
            <button
              type="button"
              onClick={() => void loadMonitorStatus({ notify: false })}
              disabled={isFetchingStatus}
              className="w-8 h-8 rounded-full bg-slate-900 active:bg-slate-700 text-white flex items-center justify-center disabled:opacity-60 cursor-pointer shadow-2xs"
              aria-label="Refresh"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isFetchingStatus ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
      </header>

      {/* Brief Floating Toast */}
      {toastMsg && (
        <div className="max-w-lg mx-auto px-4 pt-2">
          <div
            className={`rounded-xl px-3 py-2 text-xs font-medium shadow-xs border ${
              toastMsg.type === "ok"
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : "bg-red-50 border-red-200 text-red-700"
            }`}
          >
            {toastMsg.text}
          </div>
        </div>
      )}

      <div className="max-w-lg mx-auto px-4 pt-3 space-y-3">
        {/* Compact iOS Install Tip (ONLY shown in Safari browser before Home Screen install) */}
        {isIos && !isStandalone && (
          <div className="rounded-2xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-amber-900">
            <Smartphone className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              Tap <b>Share</b> → <b>Add to Home Screen</b> to enable iPhone push alerts.
            </span>
          </div>
        )}

        {/* Single-Row Date & Auto-Check Strip */}
        <div className="rounded-2xl bg-white border border-slate-200/80 px-3.5 py-2.5 shadow-2xs flex items-center justify-between gap-2">
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="text-sm font-semibold text-slate-900 bg-transparent focus:outline-none"
          />

          <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoPoll}
              onChange={(e) => setAutoPoll(e.target.checked)}
              className="h-3.5 w-3.5 accent-emerald-600 rounded"
            />
            <span>Live 60s</span>
          </label>
        </div>

        {statusError && (
          <div className="rounded-2xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
            {statusError}
          </div>
        )}

        {snapshot && (
          <>
            {/* Minimalist 2-Card Summary */}
            <section className="grid grid-cols-2 gap-2.5">
              <div className="rounded-2xl bg-white border border-slate-200/80 p-3.5 shadow-2xs">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] font-medium text-slate-500">Sales Entry</span>
                  {snapshot.allSalesEntered ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-500" />
                  )}
                </div>
                <div
                  className={`text-[17px] font-bold tracking-tight ${
                    snapshot.allSalesEntered ? "text-emerald-700" : "text-amber-700"
                  }`}
                >
                  {snapshot.allSalesEntered
                    ? "All Entered"
                    : `${snapshot.totalRemainingQty.toLocaleString()} Left`}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {snapshot.fullyEnteredCount}/{snapshot.totalGames} complete
                </div>
              </div>

              <div className="rounded-2xl bg-white border border-slate-200/80 p-3.5 shadow-2xs">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] font-medium text-slate-500">Confirmed</span>
                  <Clock className="w-4 h-4 text-sky-600" />
                </div>
                <div className="text-[17px] font-bold tracking-tight text-slate-900">
                  {snapshot.confirmedCount} / {snapshot.totalGames}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {snapshot.totalSoldQty.toLocaleString()} sold • {snapshot.totalUnsoldQty.toLocaleString()} ret
                </div>
              </div>
            </section>

            {/* Lotteries Section */}
            <section className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Lotteries
                </span>
                <span className="text-[11px] text-slate-400">
                  {new Date(snapshot.fetchedAt).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </div>

              {snapshot.games.length === 0 ? (
                <div className="rounded-2xl bg-white border border-slate-200/80 p-6 text-center text-xs text-slate-400">
                  No draws found for {snapshot.date}
                </div>
              ) : (
                <div className="rounded-2xl bg-white border border-slate-200/80 shadow-2xs divide-y divide-slate-100 overflow-hidden">
                  {snapshot.games.map((g) => (
                    <div key={g.gameId} className="px-3.5 py-3 space-y-2">
                      {/* Top row: Code + Status on left, Confirmation Time + PDF on right */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[15px] font-bold text-slate-900">{g.gameId}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              g.isConfirmed
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-amber-50 text-amber-700"
                            }`}
                          >
                            {g.dlbStatus}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <div className="text-right">
                            <div className="text-xs font-mono font-semibold text-slate-800">
                              {formatTimeOnly(g.confirmedTime)}
                            </div>
                            {g.confirmedTime && formatDateBadge(g.confirmedTime) && (
                              <div className="text-[9px] text-slate-400 leading-none">
                                {formatDateBadge(g.confirmedTime)}
                              </div>
                            )}
                          </div>
                          <a
                            href={`https://online.dlb.lk/ReportGenerator/DistributorStock/${g.gameId};${snapshot.date}`}
                            target="_blank"
                            rel="noreferrer"
                            className="w-7 h-7 rounded-lg bg-slate-100 active:bg-slate-200 text-slate-600 flex items-center justify-center"
                            aria-label={`Open ${g.gameId} PDF`}
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </div>

                      {/* Bottom compact metrics row */}
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <div className="flex items-center gap-2.5 font-mono">
                          <span>Ord {g.ordered}</span>
                          <span className="text-slate-700 font-semibold">Sold {g.sold}</span>
                          <span>Ret {g.unsold}</span>
                        </div>

                        <span
                          className={`font-semibold ${
                            g.remainingAvailableQty === 0
                              ? "text-emerald-600"
                              : "text-red-600"
                          }`}
                        >
                          {g.remainingAvailableQty === 0
                            ? "0 left ✓"
                            : `${g.remainingAvailableQty} left ⚠`}
                        </span>
                      </div>

                      {g.stockErrors.length > 0 && (
                        <div className="rounded-lg bg-red-50 px-2.5 py-1 text-[11px] text-red-700">
                          {g.stockErrors.join(", ")}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {/* Compact Modal Sheet for Push Settings & Background Cron URL */}
      {showPushSheet && (
        <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-3">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-sm font-bold text-slate-900">Push Alerts</div>
              <button
                type="button"
                onClick={() => setShowPushSheet(false)}
                className="w-7 h-7 rounded-full bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-slate-500">
              {isSubscribed
                ? `Active on this device (${subscriberCount} device registered)`
                : "Not active on this device"}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void handleSendTestPush()}
                disabled={pushBusy || !isSubscribed}
                className="px-3 py-2 rounded-xl bg-slate-900 disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Test Push</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowPushSheet(false);
                  void loadMonitorStatus({ notify: true, forceAlert: true });
                }}
                disabled={isFetchingStatus || subscriberCount === 0}
                className="px-3 py-2 rounded-xl bg-sky-600 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
              >
                Check &amp; Push
              </button>
            </div>

            {isSubscribed ? (
              <button
                type="button"
                onClick={() => void handleDisablePush()}
                disabled={pushBusy}
                className="w-full px-3 py-2 rounded-xl border border-red-200 bg-red-50 text-red-700 text-xs font-semibold cursor-pointer"
              >
                Turn Off Alerts on This Device
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleEnablePush()}
                disabled={pushBusy}
                className="w-full px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
              >
                Enable Alerts on This Device
              </button>
            )}

            <div className="pt-2 border-t border-slate-100 space-y-1.5">
              <div className="text-[11px] font-medium text-slate-500">
                Auto-check URL (for cron-job.org / Power Automate):
              </div>
              <div className="flex items-center gap-2 rounded-xl bg-slate-50 border border-slate-200 p-2">
                <code className="flex-1 text-[10px] text-slate-700 break-all">
                  {webhookOrigin}/api/admin-monitor/status?notify=1
                </code>
                <button
                  type="button"
                  onClick={handleCopyCronUrl}
                  className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 text-[10px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {copiedWebhook ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedWebhook ? "Copied" : "Copy"}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
