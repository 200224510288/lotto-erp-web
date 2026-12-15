// app/lib/dlbPortalRanges.ts
// Server-side helper to authenticate with https://online.dlb.lk and fetch
// live issuable stock ranges from /api/DealerIssuableStocks/{Loc}.

import type {
  DlbPortalDrawStock,
  DlbPortalGameStock,
  DlbPortalRange,
  DlbPortalStocksResponse,
} from "./dlbRangeMatching";

export type {
  DlbPortalDrawStock,
  DlbPortalGameStock,
  DlbPortalRange,
  DlbPortalStocksResponse,
};

const DLB_BASE_URL = "https://online.dlb.lk";
const SESSION_TTL_MS = 15 * 60 * 1000; // 15 minutes
const STOCKS_CACHE_TTL_MS = 20 * 1000; // 20 seconds

type RawAvailableRange = {
  StartNo?: string;
  EndNo?: string;
  Qty?: number;
};

type RawStockEntry = {
  DrawDate?: string;
  Series?: string;
  Description?: string;
  UnitPrize?: number;
  Qty?: number;
  AvailableQty?: number;
  AvailableRanges?: RawAvailableRange[];
};

type RawGameStock = {
  GameCode?: string;
  Description?: string;
  Stocks?: RawStockEntry[];
};

type RawDealerIssuableStocksPayload = {
  DrawStocks?: RawGameStock[];
};

type CachedSession = {
  cookieHeader: string;
  locId: string;
  expiresAt: number;
};

type CachedStocks = {
  data: DlbPortalStocksResponse;
  expiresAt: number;
};

const globalCache = globalThis as typeof globalThis & {
  __dlbPortalSession?: CachedSession | null;
  __dlbPortalStocksCache?: CachedStocks | null;
  __dlbPortalInFlight?: Promise<DlbPortalStocksResponse> | null;
};

class CookieJar {
  private cookies = new Map<string, string>();

  updateFromResponse(res: Response) {
    const rawList: string[] =
      typeof res.headers.getSetCookie === "function"
        ? res.headers.getSetCookie()
        : res.headers.get("set-cookie")
          ? [res.headers.get("set-cookie") as string]
          : [];

    for (const entry of rawList) {
      const firstPart = entry.split(";")[0];
      const eq = firstPart.indexOf("=");
      if (eq <= 0) continue;
      const name = firstPart.slice(0, eq).trim();
      const val = firstPart.slice(eq + 1).trim();
      if (val === "" && entry.toLowerCase().includes("expires=thu, 01 jan 1970")) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, val);
      }
    }
  }

  has(name: string): boolean {
    return this.cookies.has(name);
  }

  toHeader(): string {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }
}

export function normalizeDlbDateToIso(ddmmyyyy: string | null | undefined): string {
  const raw = (ddmmyyyy || "").trim();
  const match = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return "";
  const day = match[1].padStart(2, "0");
  const month = match[2].padStart(2, "0");
  const year = match[3];
  return `${year}-${month}-${day}`;
}

export function computeRecommendedTrim(
  series: string | null | undefined,
  startNo: string | null | undefined
): 1 | 2 {
  const cleanDigits = String(startNo || "").replace(/[^\d]/g, "");
  if (cleanDigits.length >= 8) {
    const numericLen = String(Number(cleanDigits)).length;
    if (numericLen <= 8) return 1;
    return 2;
  }
  const cleanSeries = (series || "").trim();
  if (cleanSeries.length === 2 && cleanSeries.startsWith("0")) {
    return 1;
  }
  return 2;
}

export function transformRawDrawStocks(
  rawDrawStocks: RawGameStock[] | null | undefined
): DlbPortalGameStock[] {
  if (!Array.isArray(rawDrawStocks)) return [];

  return rawDrawStocks
    .filter((g) => Boolean(g?.GameCode))
    .map((g) => ({
      gameCode: String(g.GameCode).trim().toUpperCase(),
      description: String(g.Description || g.GameCode || "").trim(),
      stocks: Array.isArray(g.Stocks)
        ? g.Stocks.map((st) => {
            const ranges: DlbPortalRange[] = Array.isArray(st.AvailableRanges)
              ? st.AvailableRanges.filter((r) => r?.StartNo && r?.EndNo).map((r) => ({
                  startNo: String(r.StartNo).trim(),
                  endNo: String(r.EndNo).trim(),
                  qty: Number(r.Qty ?? 0),
                }))
              : [];

            const firstStart = ranges[0]?.startNo;
            return {
              drawDate: String(st.DrawDate || "").trim(),
              drawDateIso: normalizeDlbDateToIso(st.DrawDate),
              series: String(st.Series || "").trim(),
              description: String(st.Description || "").trim(),
              unitPrize: Number(st.UnitPrize ?? 0),
              qty: Number(st.Qty ?? 0),
              availableQty: Number(st.AvailableQty ?? 0),
              recommendedTrim: computeRecommendedTrim(st.Series, firstStart),
              availableRanges: ranges,
            };
          })
        : [],
    }));
}

function extractAntiForgeryToken(html: string): string | null {
  const match =
    html.match(/name="__RequestVerificationToken"[^>]*value="([^"]+)"/i) ||
    html.match(/value="([^"]+)"[^>]*name="__RequestVerificationToken"/i);
  return match ? match[1] : null;
}

function extractLocId(html: string): string | null {
  const initMatch = html.match(/ng-init="initOrder\('([^']+)'\)"/i);
  if (initMatch?.[1]) return initMatch[1].trim();

  const selectMatch = html.match(/<select[^>]*id="Loc"[^>]*>[\s\S]*?<option[^>]*value="([^"]+)"/i);
  if (selectMatch?.[1]) return selectMatch[1].trim();

  return null;
}

async function createAuthenticatedSession(
  userId: string,
  password: string,
  overrideLocId?: string
): Promise<CachedSession> {
  const jar = new CookieJar();

  const loginGet = await fetch(`${DLB_BASE_URL}/Account/Login?ReturnUrl=%2FDealerOrder%2FCreate`, {
    redirect: "manual",
    cache: "no-store",
  });
  jar.updateFromResponse(loginGet);

  if (!loginGet.ok) {
    throw new Error(`Failed to open DLB login page (HTTP ${loginGet.status}).`);
  }

  const loginHtml = await loginGet.text();
  const token = extractAntiForgeryToken(loginHtml);
  if (!token) {
    throw new Error("Could not extract DLB login verification token.");
  }

  const loginPost = await fetch(`${DLB_BASE_URL}/Account/Login?ReturnUrl=%2FDealerOrder%2FCreate`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: jar.toHeader(),
    },
    body: new URLSearchParams({
      __RequestVerificationToken: token,
      UserId: userId,
      Password: password,
      RememberMe: "false",
    }).toString(),
    redirect: "manual",
    cache: "no-store",
  });
  jar.updateFromResponse(loginPost);

  if (loginPost.status !== 302 || !jar.has(".AspNet.ApplicationCookie")) {
    throw new Error(
      "DLB portal login failed. Please verify DLB_PORTAL_USER and DLB_PORTAL_PASSWORD."
    );
  }

  let locId = (overrideLocId || "").trim();
  if (!locId) {
    const createRes = await fetch(`${DLB_BASE_URL}/DealerOrder/Create`, {
      headers: { Cookie: jar.toHeader() },
      redirect: "manual",
      cache: "no-store",
    });
    jar.updateFromResponse(createRes);

    if (!createRes.ok) {
      throw new Error(`Failed to open DLB DealerOrder/Create (HTTP ${createRes.status}).`);
    }

    const createHtml = await createRes.text();
    const discovered = extractLocId(createHtml);
    if (!discovered) {
      throw new Error("Could not discover Distribution Center ID on DLB portal.");
    }
    locId = discovered;
  }

  return {
    cookieHeader: jar.toHeader(),
    locId,
    expiresAt: Date.now() + SESSION_TTL_MS,
  };
}

async function fetchRawStocksWithSession(
  session: CachedSession
): Promise<{ needsReauth: true } | { needsReauth: false; payload: RawDealerIssuableStocksPayload }> {
  const apiUrl = `${DLB_BASE_URL}/api/DealerIssuableStocks/${encodeURIComponent(session.locId)}`;
  const res = await fetch(apiUrl, {
    headers: {
      Accept: "application/json",
      Cookie: session.cookieHeader,
    },
    redirect: "manual",
    cache: "no-store",
  });

  if (res.status === 302 || res.status === 401 || res.status === 403) {
    return { needsReauth: true };
  }

  if (!res.ok) {
    throw new Error(`DLB stocks endpoint returned HTTP ${res.status}.`);
  }

  const contentType = res.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return { needsReauth: true };
  }

  const payload = (await res.json()) as RawDealerIssuableStocksPayload;
  return { needsReauth: false, payload };
}

export async function fetchDlbPortalStocks(options?: {
  forceRefresh?: boolean;
}): Promise<DlbPortalStocksResponse> {
  const forceRefresh = Boolean(options?.forceRefresh);
  const now = Date.now();

  if (!forceRefresh && globalCache.__dlbPortalStocksCache && globalCache.__dlbPortalStocksCache.expiresAt > now) {
    return globalCache.__dlbPortalStocksCache.data;
  }

  if (!forceRefresh && globalCache.__dlbPortalInFlight) {
    return globalCache.__dlbPortalInFlight;
  }

  const run = async (): Promise<DlbPortalStocksResponse> => {
    const userId = process.env.DLB_PORTAL_USER?.trim();
    const password = process.env.DLB_PORTAL_PASSWORD?.trim();
    const overrideLocId = process.env.DLB_PORTAL_LOC?.trim();

    if (!userId || !password) {
      throw new Error(
        "MISSING_CREDENTIALS: DLB_PORTAL_USER and DLB_PORTAL_PASSWORD must be configured on the server."
      );
    }

    let session = globalCache.__dlbPortalSession;
    if (!session || session.expiresAt <= Date.now() || forceRefresh) {
      session = await createAuthenticatedSession(userId, password, overrideLocId);
      globalCache.__dlbPortalSession = session;
    }

    let result = await fetchRawStocksWithSession(session);
    if (result.needsReauth) {
      session = await createAuthenticatedSession(userId, password, overrideLocId);
      globalCache.__dlbPortalSession = session;
      result = await fetchRawStocksWithSession(session);
      if (result.needsReauth) {
        throw new Error("DLB portal session expired and re-authentication was rejected.");
      }
    }

    const response: DlbPortalStocksResponse = {
      locId: session.locId,
      fetchedAt: new Date().toISOString(),
      games: transformRawDrawStocks(result.payload.DrawStocks),
    };

    globalCache.__dlbPortalStocksCache = {
      data: response,
      expiresAt: Date.now() + STOCKS_CACHE_TTL_MS,
    };

    return response;
  };

  const promise = run().finally(() => {
    globalCache.__dlbPortalInFlight = null;
  });

  globalCache.__dlbPortalInFlight = promise;
  return promise;
}
