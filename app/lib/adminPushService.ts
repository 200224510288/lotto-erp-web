// app/lib/adminPushService.ts
// Server-side Web Push notification & DLB Sales/Confirmation Monitor service.

import crypto from "node:crypto";
import * as webpush from "web-push";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  where,
} from "firebase/firestore";
import { db } from "./firebase";
import { fetchDlbPortalStocks, fetchWithDlbPortalSession } from "./dlbPortalRanges";
import { findMatchingDlbDraw, findMatchingDlbGameStock } from "./dlbRangeMatching";

export interface StoredPushSubscription {
  id: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  deviceLabel?: string;
  userEmail?: string;
  updatedAt: number;
}

export interface AdminMonitorGameStatus {
  gameId: string;
  gameDescription: string;
  ordered: number;
  sold: number;
  unsold: number;
  dlbStatus: string;
  isConfirmed: boolean;
  confirmedTime: string | null;
  confirmedUser: string | null;
  stockErrors: string[];
  remainingAvailableQty: number;
  remainingRangesCount: number;
  isSalesFullyEntered: boolean;
  hasSalesFile: boolean;
  hasReturnFile: boolean;
}

export interface AdminMonitorSnapshot {
  date: string;
  fetchedAt: string;
  colomboTime: string;
  totalGames: number;
  confirmedCount: number;
  fullyEnteredCount: number;
  totalOrderedQty: number;
  totalSoldQty: number;
  totalUnsoldQty: number;
  totalRemainingQty: number;
  allSalesEntered: boolean;
  allConfirmed: boolean;
  hasStockErrors: boolean;
  games: AdminMonitorGameStatus[];
}

export interface MonitorNotificationState {
  date: string;
  confirmedGames: Record<string, string>;
  allSalesEnteredNotified: boolean;
  allConfirmedNotified: boolean;
  lastStallAlertAt: number;
  updatedAt: number;
}

const PUSH_COLLECTION = "push_subscriptions";
const MONITOR_STATE_COLLECTION = "admin_monitor_state";

type RawDrawStatusRow = {
  GameId?: string;
  GameDescription?: string;
  Ordered?: number;
  Sold?: number;
  UnSold?: number;
  Status?: string;
  ConfirmedUser?: string;
  ConfirmedTime?: string;
  StockErrors?: unknown[];
};

export function getColomboNowInfo(): { dateIso: string; timeLabel: string; hour24: number; minute: number } {
  const now = new Date();
  const colomboMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  const colombo = new Date(colomboMs);
  const y = colombo.getUTCFullYear();
  const m = String(colombo.getUTCMonth() + 1).padStart(2, "0");
  const d = String(colombo.getUTCDate()).padStart(2, "0");
  const hour24 = colombo.getUTCHours();
  const minute = colombo.getUTCMinutes();
  const ampm = hour24 >= 12 ? "PM" : "AM";
  const h12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const timeLabel = `${String(h12).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${ampm}`;
  return {
    dateIso: `${y}-${m}-${d}`,
    timeLabel,
    hour24,
    minute,
  };
}

function getVapidConfig() {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || "";
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() || "";
  const subject = process.env.VAPID_SUBJECT?.trim() || "mailto:admin@lottokore.lk";

  if (!publicKey || !privateKey) {
    throw new Error(
      "MISSING_VAPID_KEYS: NEXT_PUBLIC_VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must be configured on the server."
    );
  }
  webpush.setVapidDetails(subject, publicKey, privateKey);
  return { publicKey, privateKey, subject };
}

export function hashEndpoint(endpoint: string): string {
  return crypto.createHash("sha256").update(endpoint).digest("hex").slice(0, 32);
}

export async function savePushSubscription(params: {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  deviceLabel?: string;
  userEmail?: string;
}): Promise<StoredPushSubscription> {
  const id = hashEndpoint(params.endpoint);
  const record: StoredPushSubscription = {
    id,
    endpoint: params.endpoint,
    keys: {
      p256dh: params.keys.p256dh,
      auth: params.keys.auth,
    },
    deviceLabel: params.deviceLabel || "Admin Device",
    userEmail: params.userEmail || "",
    updatedAt: Date.now(),
  };
  await setDoc(doc(db, PUSH_COLLECTION, id), record);
  return record;
}

export async function removePushSubscription(endpoint: string): Promise<void> {
  const id = hashEndpoint(endpoint);
  await deleteDoc(doc(db, PUSH_COLLECTION, id));
}

export async function listPushSubscriptions(): Promise<StoredPushSubscription[]> {
  const snap = await getDocs(collection(db, PUSH_COLLECTION));
  const out: StoredPushSubscription[] = [];
  snap.forEach((d) => {
    const data = d.data() as StoredPushSubscription;
    if (data?.endpoint && data?.keys?.p256dh && data?.keys?.auth) {
      out.push({ ...data, id: d.id });
    }
  });
  return out;
}

export async function sendPushToAllSubscribers(payload: {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}): Promise<{ sent: number; failed: number; removed: number }> {
  getVapidConfig();
  const subs = await listPushSubscriptions();
  if (subs.length === 0) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  let sent = 0;
  let failed = 0;
  let removed = 0;

  const messageJson = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url || "/admin-monitor",
    tag: payload.tag || "lottoadmin-alert",
  });

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: sub.keys,
          },
          messageJson,
          { TTL: 3600 }
        );
        sent++;
      } catch (err: unknown) {
        const statusCode = (err as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await deleteDoc(doc(db, PUSH_COLLECTION, sub.id)).catch(() => {});
          removed++;
        } else {
          console.error("WebPush send failed:", statusCode || err);
          failed++;
        }
      }
    })
  );

  return { sent, failed, removed };
}

export async function buildAdminMonitorSnapshot(dateIso: string): Promise<AdminMonitorSnapshot> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) {
    throw new Error("Invalid date format. Expected YYYY-MM-DD.");
  }

  const [drawStatusRes, stocksRes, salesSnap, returnSnap] = await Promise.all([
    fetchWithDlbPortalSession(
      "adminMonitorDrawStatus",
      `/api/DistributorDrawStatus/${encodeURIComponent(dateIso)}`,
      { accept: "application/json", timeoutMs: 12000 }
    ),
    fetchDlbPortalStocks({ forceRefresh: true }).catch(() => null),
    getDocs(query(collection(db, "erp_uploads"), where("uploadDate", "==", dateIso))).catch(() => null),
    getDocs(query(collection(db, "return_uploads"), where("uploadDate", "==", dateIso))).catch(() => null),
  ]);

  if (drawStatusRes.statusCode < 200 || drawStatusRes.statusCode >= 300) {
    throw new Error(`DLB DistributorDrawStatus returned HTTP ${drawStatusRes.statusCode}.`);
  }

  const rawStatuses = JSON.parse(drawStatusRes.body) as RawDrawStatusRow[];
  const salesGamesSet = new Set<string>();
  salesSnap?.forEach((d) => {
    const gid = String(d.data()?.gameId || "").trim().toUpperCase();
    if (gid) salesGamesSet.add(gid);
  });
  const returnGamesSet = new Set<string>();
  returnSnap?.forEach((d) => {
    const gid = String(d.data()?.gameId || "").trim().toUpperCase();
    if (gid) returnGamesSet.add(gid);
  });

  const portalGames = stocksRes?.games || [];

  const games: AdminMonitorGameStatus[] = rawStatuses.map((ds) => {
    const gameId = String(ds.GameId || "").trim().toUpperCase();
    const ordered = Number(ds.Ordered ?? 0);
    const sold = Number(ds.Sold ?? 0);
    const unsold = Number(ds.UnSold ?? 0);
    const dlbStatus = String(ds.Status || "Pending").trim();
    const isConfirmed = dlbStatus.toLowerCase() === "confirmed";
    const confirmedTime = ds.ConfirmedTime ? String(ds.ConfirmedTime).trim() : null;
    const confirmedUser = ds.ConfirmedUser ? String(ds.ConfirmedUser).trim() : null;
    const stockErrors = Array.isArray(ds.StockErrors) ? ds.StockErrors.map(String) : [];

    // Check remaining issuable stock on DLB portal for this game + draw date
    const gameStock = findMatchingDlbGameStock(portalGames, gameId);
    const { exactMatch } = findMatchingDlbDraw(gameStock, dateIso);
    const remainingAvailableQty = exactMatch ? Number(exactMatch.availableQty ?? 0) : 0;
    const remainingRangesCount = exactMatch ? exactMatch.availableRanges.length : 0;

    // A game's sales entry is complete when no remaining issuable stock sits unentered on DLB
    const isSalesFullyEntered =
      remainingAvailableQty === 0 && (isConfirmed || sold > 0 || unsold > 0);

    return {
      gameId,
      gameDescription: String(ds.GameDescription || gameId).trim(),
      ordered,
      sold,
      unsold,
      dlbStatus,
      isConfirmed,
      confirmedTime,
      confirmedUser,
      stockErrors,
      remainingAvailableQty,
      remainingRangesCount,
      isSalesFullyEntered,
      hasSalesFile: salesGamesSet.has(gameId),
      hasReturnFile: returnGamesSet.has(gameId),
    };
  });

  const totalGames = games.length;
  const confirmedCount = games.filter((g) => g.isConfirmed).length;
  const fullyEnteredCount = games.filter((g) => g.isSalesFullyEntered).length;
  const totalOrderedQty = games.reduce((s, g) => s + g.ordered, 0);
  const totalSoldQty = games.reduce((s, g) => s + g.sold, 0);
  const totalUnsoldQty = games.reduce((s, g) => s + g.unsold, 0);
  const totalRemainingQty = games.reduce((s, g) => s + g.remainingAvailableQty, 0);

  return {
    date: dateIso,
    fetchedAt: new Date().toISOString(),
    colomboTime: getColomboNowInfo().timeLabel,
    totalGames,
    confirmedCount,
    fullyEnteredCount,
    totalOrderedQty,
    totalSoldQty,
    totalUnsoldQty,
    totalRemainingQty,
    allSalesEntered: totalGames > 0 && totalRemainingQty === 0 && fullyEnteredCount === totalGames,
    allConfirmed: totalGames > 0 && confirmedCount === totalGames,
    hasStockErrors: games.some((g) => g.stockErrors.length > 0),
    games,
  };
}

export async function evaluateAndNotifyAdminMonitor(
  dateIso: string,
  options?: { forceAlert?: boolean; customMessage?: string }
): Promise<{
  snapshot: AdminMonitorSnapshot;
  notificationsSent: string[];
  pushResult: { sent: number; failed: number; removed: number };
}> {
  const snapshot = await buildAdminMonitorSnapshot(dateIso);
  const stateRef = doc(db, MONITOR_STATE_COLLECTION, dateIso);
  const stateSnap = await getDoc(stateRef).catch(() => null);

  const prev: MonitorNotificationState = stateSnap?.exists()
    ? (stateSnap.data() as MonitorNotificationState)
    : {
        date: dateIso,
        confirmedGames: {},
        allSalesEnteredNotified: false,
        allConfirmedNotified: false,
        lastStallAlertAt: 0,
        updatedAt: 0,
      };

  const nextState: MonitorNotificationState = {
    date: dateIso,
    confirmedGames: { ...(prev.confirmedGames || {}) },
    allSalesEnteredNotified: Boolean(prev.allSalesEnteredNotified),
    allConfirmedNotified: Boolean(prev.allConfirmedNotified),
    lastStallAlertAt: prev.lastStallAlertAt || 0,
    updatedAt: Date.now(),
  };

  const notificationsToSend: { title: string; body: string; tag: string }[] = [];

  if (options?.customMessage) {
    notificationsToSend.push({
      title: `⚠ LottoAdmin Alert (${dateIso})`,
      body: options.customMessage,
      tag: `custom-${dateIso}`,
    });
  }

  // 1. Detect newly confirmed lotteries and record confirmation times
  const newlyConfirmed: AdminMonitorGameStatus[] = [];
  for (const g of snapshot.games) {
    if (g.isConfirmed && !nextState.confirmedGames[g.gameId]) {
      nextState.confirmedGames[g.gameId] = g.confirmedTime || snapshot.colomboTime;
      newlyConfirmed.push(g);
    }
  }

  if (snapshot.allConfirmed && (!nextState.allConfirmedNotified || options?.forceAlert)) {
    nextState.allConfirmedNotified = true;
    const summaryLines = snapshot.games
      .map((g) => `${g.gameId}: ${g.confirmedTime || "Confirmed"} (${g.sold}/${g.unsold})`)
      .join(" | ");
    notificationsToSend.push({
      title: `🎉 All ${snapshot.totalGames} Lotteries Confirmed (${dateIso})`,
      body: summaryLines,
      tag: `all-confirmed-${dateIso}`,
    });
  } else if (newlyConfirmed.length > 0) {
    const lines = newlyConfirmed
      .map((g) => `${g.gameId} @ ${g.confirmedTime || snapshot.colomboTime} (Sold ${g.sold}, Unsold ${g.unsold})`)
      .join(" | ");
    notificationsToSend.push({
      title: `✓ ${newlyConfirmed.length} Lottery Confirmed (${snapshot.confirmedCount}/${snapshot.totalGames})`,
      body: lines,
      tag: `confirmed-step-${dateIso}`,
    });
  }

  // 2. Detect when all sales have been entered in DLB DMS (0 unentered stock left)
  if (snapshot.allSalesEntered && !nextState.allSalesEnteredNotified) {
    nextState.allSalesEnteredNotified = true;
    if (!snapshot.allConfirmed) {
      notificationsToSend.push({
        title: `✅ All Sales Entered in DLB DMS (${dateIso})`,
        body: `All ${snapshot.totalGames} games have 0 tickets left unentered. Waiting for close confirmation (${snapshot.confirmedCount}/${snapshot.totalGames}).`,
        tag: `sales-entered-${dateIso}`,
      });
    }
  }

  // 3. Detect stopped/incomplete automation (remaining tickets > 0 or stock errors or pending after 14:30 SL)
  const colomboNow = getColomboNowInfo();
  const isTodayAfterCutoff =
    colomboNow.dateIso === dateIso &&
    (colomboNow.hour24 > 14 || (colomboNow.hour24 === 14 && colomboNow.minute >= 30));
  const shouldAutoStallCheck =
    isTodayAfterCutoff &&
    (!snapshot.allSalesEntered || !snapshot.allConfirmed || snapshot.hasStockErrors) &&
    Date.now() - (nextState.lastStallAlertAt || 0) >= 30 * 60 * 1000;

  if ((options?.forceAlert && (!snapshot.allSalesEntered || !snapshot.allConfirmed || snapshot.hasStockErrors)) || shouldAutoStallCheck) {
    const incomplete = snapshot.games.filter(
      (g) => g.remainingAvailableQty > 0 || !g.isConfirmed || g.stockErrors.length > 0
    );
    if (incomplete.length > 0) {
      nextState.lastStallAlertAt = Date.now();
      const details = incomplete
        .map((g) => {
          if (g.remainingAvailableQty > 0) return `${g.gameId}: ${g.remainingAvailableQty} unentered`;
          if (g.stockErrors.length > 0) return `${g.gameId}: stock error`;
          return `${g.gameId}: ${g.dlbStatus}`;
        })
        .join(" | ");
      notificationsToSend.push({
        title: `⚠ DLB Status Check (${snapshot.confirmedCount}/${snapshot.totalGames} Confirmed)`,
        body: details,
        tag: `stall-check-${dateIso}`,
      });
    }
  }

  await setDoc(stateRef, nextState).catch((err) => {
    console.warn("Could not persist admin monitor state:", err);
  });

  let totalSent = 0;
  let totalFailed = 0;
  let totalRemoved = 0;
  const sentTitles: string[] = [];

  for (const n of notificationsToSend) {
    const res = await sendPushToAllSubscribers({
      title: n.title,
      body: n.body,
      url: `/admin-monitor?date=${dateIso}`,
      tag: n.tag,
    });
    totalSent += res.sent;
    totalFailed += res.failed;
    totalRemoved += res.removed;
    sentTitles.push(`${n.title}: ${n.body}`);
  }

  return {
    snapshot,
    notificationsSent: sentTitles,
    pushResult: { sent: totalSent, failed: totalFailed, removed: totalRemoved },
  };
}
