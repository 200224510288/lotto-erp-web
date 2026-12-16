// app/lib/dlbPortalRanges.ts
// Server-side helper to authenticate with https://online.dlb.lk and fetch
// live issuable stock ranges from /api/DealerIssuableStocks/{Loc}.

import dns from "node:dns/promises";
import https from "node:https";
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

const DLB_HOST = "online.dlb.lk";
const DLB_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const SESSION_TTL_MS = 15 * 60 * 1000; // 15 minutes
const STOCKS_CACHE_TTL_MS = 90 * 1000; // 90 seconds
const REQUEST_TIMEOUT_MS = 6500; // 6.5 seconds per IP attempt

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
  preferredIp?: string;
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

  updateFromSetCookie(rawList: string[] | string | undefined) {
    const entries = Array.isArray(rawList)
      ? rawList
      : rawList
        ? [rawList]
        : [];

    for (const entry of entries) {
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

export type DlbHttpsResult = {
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  bodyBuffer: Buffer;
  body: string;
  usedIp: string;
};

function requestSingleIp(
  ip: string,
  path: string,
  options: {
    method?: "GET" | "POST";
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
  }
): Promise<DlbHttpsResult> {
  return new Promise((resolve, reject) => {
    const method = options.method || "GET";
    const headers: Record<string, string> = {
      Host: DLB_HOST,
      "User-Agent": DLB_USER_AGENT,
      Connection: "close",
      ...(options.headers || {}),
    };
    if (options.body !== undefined) {
      headers["Content-Length"] = String(Buffer.byteLength(options.body));
    }

    const req = https.request(
      {
        host: ip,
        port: 443,
        path,
        method,
        servername: DLB_HOST,
        headers,
        agent: false,
        timeout: options.timeoutMs ?? REQUEST_TIMEOUT_MS,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          const bodyBuffer = Buffer.concat(chunks);
          resolve({
            statusCode: res.statusCode ?? 0,
            headers: res.headers,
            bodyBuffer,
            body: bodyBuffer.toString("utf8"),
            usedIp: ip,
          });
        });
      }
    );

    req.on("timeout", () => {
      const err = new Error(`Timed out after ${options.timeoutMs ?? REQUEST_TIMEOUT_MS}ms`) as Error & {
        code?: string;
      };
      err.code = "ETIMEDOUT";
      req.destroy(err);
    });

    req.on("error", (err) => {
      reject(err);
    });

    if (options.body !== undefined) {
      req.write(options.body);
    }
    req.end();
  });
}

async function resolveDlbIps(preferredIp?: string): Promise<string[]> {
  try {
    const records = await dns.lookup(DLB_HOST, { all: true, family: 4 });
    const unique = [...new Set(records.map((r) => r.address))];
    if (preferredIp && unique.includes(preferredIp)) {
      return [preferredIp, ...unique.filter((ip) => ip !== preferredIp)];
    }
    return unique;
  } catch {
    return preferredIp ? [preferredIp] : [];
  }
}

async function dlbHttpsRequest(
  step: string,
  path: string,
  options: {
    method?: "GET" | "POST";
    headers?: Record<string, string>;
    body?: string;
    preferredIp?: string;
    timeoutMs?: number;
  } = {}
): Promise<DlbHttpsResult> {
  const ips = await resolveDlbIps(options.preferredIp);
  if (ips.length === 0) {
    throw new Error(`[${step}] DNS lookup returned no IPv4 addresses for ${DLB_HOST}.`);
  }

  const errors: string[] = [];
  for (const ip of ips) {
    try {
      return await requestSingleIp(ip, path, options);
    } catch (err: unknown) {
      const e = err as Error & { code?: string };
      errors.push(`${ip}: ${e.code || "ERR"} (${e.message})`);
    }
  }

  throw new Error(`[${step}] Unable to reach ${DLB_HOST} (${errors.join("; ")})`);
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
  const cleanSeries = (series || "").trim();
  if (cleanSeries.length > 0) {
    if (cleanSeries.startsWith("0") || cleanSeries.length === 1) {
      return 1;
    }
    return 2;
  }
  const cleanDigits = String(startNo || "").replace(/[^\d]/g, "");
  if (cleanDigits.length >= 8) {
    if (cleanDigits.startsWith("0")) return 1;
    const numericLen = String(Number(cleanDigits)).length;
    if (numericLen <= 8) return 1;
    return 2;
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

  const loginGet = await dlbHttpsRequest(
    "loginGet",
    "/Account/Login?ReturnUrl=%2FDealerOrder%2FCreate"
  );
  jar.updateFromSetCookie(loginGet.headers["set-cookie"]);

  if (loginGet.statusCode < 200 || loginGet.statusCode >= 300) {
    throw new Error(`Failed to open DLB login page (HTTP ${loginGet.statusCode}).`);
  }

  const token = extractAntiForgeryToken(loginGet.body);
  if (!token) {
    throw new Error("Could not extract DLB login verification token.");
  }

  const preferredIp = loginGet.usedIp;
  const loginPost = await dlbHttpsRequest(
    "loginPost",
    "/Account/Login?ReturnUrl=%2FDealerOrder%2FCreate",
    {
      method: "POST",
      preferredIp,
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
    }
  );
  jar.updateFromSetCookie(loginPost.headers["set-cookie"]);

  if (loginPost.statusCode !== 302 || !jar.has(".AspNet.ApplicationCookie")) {
    throw new Error(
      `DLB portal login failed (HTTP ${loginPost.statusCode}). Please verify DLB_PORTAL_USER and DLB_PORTAL_PASSWORD.`
    );
  }

  let locId = (overrideLocId || "").trim();
  if (!locId) {
    const createRes = await dlbHttpsRequest("dealerOrderCreate", "/DealerOrder/Create", {
      preferredIp,
      headers: { Cookie: jar.toHeader() },
    });
    jar.updateFromSetCookie(createRes.headers["set-cookie"]);

    if (createRes.statusCode < 200 || createRes.statusCode >= 300) {
      throw new Error(`Failed to open DLB DealerOrder/Create (HTTP ${createRes.statusCode}).`);
    }

    const discovered = extractLocId(createRes.body);
    if (!discovered) {
      throw new Error("Could not discover Distribution Center ID on DLB portal.");
    }
    locId = discovered;
  }

  return {
    cookieHeader: jar.toHeader(),
    locId,
    preferredIp,
    expiresAt: Date.now() + SESSION_TTL_MS,
  };
}

async function fetchRawStocksWithSession(
  session: CachedSession
): Promise<{ needsReauth: true } | { needsReauth: false; payload: RawDealerIssuableStocksPayload }> {
  const apiPath = `/api/DealerIssuableStocks/${encodeURIComponent(session.locId)}`;
  const res = await dlbHttpsRequest("fetchStocks", apiPath, {
    preferredIp: session.preferredIp,
    headers: {
      Accept: "application/json",
      Cookie: session.cookieHeader,
    },
  });

  if (res.statusCode === 302 || res.statusCode === 401 || res.statusCode === 403) {
    return { needsReauth: true };
  }

  if (res.statusCode < 200 || res.statusCode >= 300) {
    throw new Error(`DLB stocks endpoint returned HTTP ${res.statusCode}.`);
  }

  const rawContentType = res.headers["content-type"];
  const contentType = Array.isArray(rawContentType)
    ? rawContentType.join(";")
    : rawContentType || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return { needsReauth: true };
  }

  const payload = JSON.parse(res.body) as RawDealerIssuableStocksPayload;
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

export async function getOrCreateDlbSession(forceRefresh = false): Promise<CachedSession> {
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
  return session;
}

export async function fetchWithDlbPortalSession(
  step: string,
  path: string,
  options: {
    accept?: string;
    timeoutMs?: number;
  } = {}
): Promise<DlbHttpsResult> {
  let session = await getOrCreateDlbSession(false);

  const call = (s: CachedSession) =>
    dlbHttpsRequest(step, path, {
      preferredIp: s.preferredIp,
      timeoutMs: options.timeoutMs,
      headers: {
        Accept: options.accept || "*/*",
        Cookie: s.cookieHeader,
      },
    });

  let res = await call(session);
  const ct = Array.isArray(res.headers["content-type"])
    ? res.headers["content-type"].join(";")
    : res.headers["content-type"] || "";
  const redirectedToLogin =
    res.statusCode === 302 ||
    res.statusCode === 401 ||
    res.statusCode === 403 ||
    (ct.toLowerCase().includes("text/html") &&
      (res.body.includes("/Account/Login") || res.body.includes("Enter Your Credentials To Login")));

  if (redirectedToLogin) {
    session = await getOrCreateDlbSession(true);
    res = await call(session);
  }

  return res;
}
