// app/lib/dlbDistributorVerify.ts
// Server-side helper to fetch CloseDrawSales status and parse DistributorStock PDF reports
// from https://online.dlb.lk for automated sales & return reconciliation.

import zlib from "node:zlib";
import { fetchWithDlbPortalSession } from "./dlbPortalRanges";
import type {
  DlbGameReportData,
  DlbPdfRange,
  DlbPdfSaleRange,
} from "./dlbReconciliation";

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

type ParsedPdfObject = {
  header: string;
  streamBuffer: Buffer | null;
};

function parsePdfObjectsByteExact(pdfBuffer: Buffer): Map<number, ParsedPdfObject> {
  const raw = pdfBuffer.toString("latin1");
  const objs = new Map<number, ParsedPdfObject>();
  const objHeaderRe = /(?:^|[\r\n])\s*(\d+)\s+0\s+obj\b/g;

  let match: RegExpExecArray | null;
  while ((match = objHeaderRe.exec(raw)) !== null) {
    const objId = Number(match[1]);
    const bodyStart = objHeaderRe.lastIndex;

    // Inspect up to 1024 bytes ahead to see if `stream` appears BEFORE `endobj`
    const probeSlice = raw.slice(bodyStart, Math.min(raw.length, bodyStart + 1024));
    const endObjToken = /\bendobj\b/.exec(probeSlice);
    const streamToken = /\bstream(?:[ \t]*\r\n|[ \t]*\n|[ \t]*\r)/.exec(probeSlice);

    if (streamToken && (!endObjToken || streamToken.index < endObjToken.index)) {
      const dict = probeSlice.slice(0, streamToken.index);
      const streamDataStart = bodyStart + streamToken.index + streamToken[0].length;
      const lenMatch = dict.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/);

      let streamBuffer: Buffer | null = null;
      let nextSearchFrom = streamDataStart;

      if (lenMatch) {
        const declaredLen = Number(lenMatch[1]);
        const streamDataEnd = Math.min(pdfBuffer.length, streamDataStart + declaredLen);
        streamBuffer = pdfBuffer.subarray(streamDataStart, streamDataEnd);
        nextSearchFrom = streamDataEnd;
      } else {
        const endStreamIdx = raw.indexOf("endstream", streamDataStart);
        if (endStreamIdx !== -1) {
          let endPos = endStreamIdx;
          if (raw[endPos - 1] === "\n") endPos--;
          if (raw[endPos - 1] === "\r") endPos--;
          streamBuffer = pdfBuffer.subarray(streamDataStart, endPos);
          nextSearchFrom = endStreamIdx + "endstream".length;
        }
      }

      const endObjIdx = raw.indexOf("endobj", nextSearchFrom);
      if (endObjIdx !== -1) {
        objHeaderRe.lastIndex = endObjIdx + "endobj".length;
      }

      objs.set(objId, {
        header: dict,
        streamBuffer,
      });
    } else {
      const endObjIdx = raw.indexOf("endobj", bodyStart);
      const header = endObjIdx !== -1 ? raw.slice(bodyStart, endObjIdx) : probeSlice;
      if (endObjIdx !== -1) {
        objHeaderRe.lastIndex = endObjIdx + "endobj".length;
      }
      objs.set(objId, { header, streamBuffer: null });
    }
  }

  return objs;
}

function getInflatedStream(obj: ParsedPdfObject | undefined): Buffer | null {
  if (!obj?.streamBuffer) return null;
  if (/\/FlateDecode\b/.test(obj.header)) {
    return zlib.inflateSync(obj.streamBuffer);
  }
  return obj.streamBuffer;
}

function parseToUnicodeCMap(cmapText: string): Map<number, string> {
  const map = new Map<number, string>();
  for (const sec of cmapText.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const pair of sec[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
      map.set(parseInt(pair[1], 16), String.fromCodePoint(parseInt(pair[2], 16)));
    }
  }
  for (const sec of cmapText.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const row of sec[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
      const start = parseInt(row[1], 16);
      const end = parseInt(row[2], 16);
      let dst = parseInt(row[3], 16);
      for (let c = start; c <= end; c++) {
        map.set(c, String.fromCodePoint(dst++));
      }
    }
  }
  return map;
}

function unescapePdfLiteralBytes(str: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i++) {
    if (str[i] === "\\" && i + 1 < str.length) {
      const nxt = str[i + 1];
      if (nxt === "n") {
        bytes.push(10);
        i++;
      } else if (nxt === "r") {
        bytes.push(13);
        i++;
      } else if (nxt === "t") {
        bytes.push(9);
        i++;
      } else if (nxt === "b") {
        bytes.push(8);
        i++;
      } else if (nxt === "f") {
        bytes.push(12);
        i++;
      } else if (/[0-7]/.test(nxt)) {
        const oct = str.slice(i + 1, i + 4).match(/^[0-7]{1,3}/)?.[0] || nxt;
        bytes.push(parseInt(oct, 8));
        i += oct.length;
      } else {
        bytes.push(nxt.charCodeAt(0));
        i++;
      }
    } else {
      bytes.push(str.charCodeAt(i));
    }
  }
  return bytes;
}

function decodePdfLiteral(litInner: string, fontMap?: Map<number, string>): string {
  return unescapePdfLiteralBytes(litInner)
    .map((b) => fontMap?.get(b) ?? String.fromCharCode(b))
    .join("");
}

function resolveOrderedPageIds(objs: Map<number, ParsedPdfObject>): number[] {
  // Locate /Catalog -> /Pages root and recursively walk /Kids
  let rootPagesId: number | null = null;
  for (const [, obj] of objs.entries()) {
    if (/\/Type\s*\/Catalog\b/.test(obj.header)) {
      const pm = obj.header.match(/\/Pages\s+(\d+)\s+0\s+R/);
      if (pm) {
        rootPagesId = Number(pm[1]);
        break;
      }
    }
  }

  const out: number[] = [];
  const visited = new Set<number>();

  function walk(nodeId: number) {
    if (visited.has(nodeId)) return;
    visited.add(nodeId);
    const obj = objs.get(nodeId);
    if (!obj) return;

    if (/\/Kids\s*\[/.test(obj.header)) {
      const km = obj.header.match(/\/Kids\s*\[([\s\S]*?)\]/);
      if (km) {
        for (const m of km[1].matchAll(/(\d+)\s+0\s+R/g)) {
          walk(Number(m[1]));
        }
      }
    } else if (/\/Type\s*\/Page\b/.test(obj.header)) {
      out.push(nodeId);
    }
  }

  if (rootPagesId !== null) {
    walk(rootPagesId);
  }

  if (out.length === 0) {
    for (const [id, obj] of objs.entries()) {
      if (/\/Type\s*\/Page\b/.test(obj.header) && !/\/Type\s*\/Pages\b/.test(obj.header)) {
        out.push(id);
      }
    }
  }
  return out;
}

export function parseDistributorStockPdfBuffer(pdfBuffer: Buffer): {
  pageCount: number;
  unsoldRanges: DlbPdfRange[];
  salesRanges: DlbPdfSaleRange[];
  pdfUnsoldTotal: number;
  pdfSalesTotal: number;
} {
  if (pdfBuffer.subarray(0, 4).toString("latin1") !== "%PDF") {
    throw new Error("Response is not a valid PDF document.");
  }

  const objs = parsePdfObjectsByteExact(pdfBuffer);

  const fontCMaps = new Map<number, Map<number, string>>();
  for (const [id, obj] of objs.entries()) {
    const tu = obj.header.match(/\/ToUnicode\s+(\d+)\s+0\s+R/);
    if (tu) {
      const cmapBuf = getInflatedStream(objs.get(Number(tu[1])));
      if (cmapBuf) {
        fontCMaps.set(id, parseToUnicodeCMap(cmapBuf.toString("latin1")));
      }
    }
  }

  const pageIds = resolveOrderedPageIds(objs);
  type ParsedLine = { page: number; y: number; cells: { x: number; text: string }[] };
  const allLines: ParsedLine[] = [];

  for (let pIdx = 0; pIdx < pageIds.length; pIdx++) {
    const pageObj = objs.get(pageIds[pIdx]);
    if (!pageObj) continue;

    const resMatch = pageObj.header.match(/\/Resources\s+(\d+)\s+0\s+R/);
    const resHeader = resMatch ? objs.get(Number(resMatch[1]))?.header || pageObj.header : pageObj.header;
    const pageFonts = new Map<string, Map<number, string> | undefined>();
    const fb = resHeader.match(/\/Font\s*<<([\s\S]*?)>>/);
    if (fb) {
      for (const fm of fb[1].matchAll(/\/([A-Za-z0-9_.-]+)\s+(\d+)\s+0\s+R/g)) {
        pageFonts.set(fm[1], fontCMaps.get(Number(fm[2])));
      }
    }

    const cm = pageObj.header.match(/\/Contents\s*(?:\[\s*([\d\sR]+)\s*\]|(\d+)\s+0\s+R)/);
    if (!cm) continue;

    const contentIds = cm[1]
      ? [...cm[1].matchAll(/(\d+)\s+0\s+R/g)].map((m) => Number(m[1]))
      : [Number(cm[2])];

    const streamText = contentIds
      .map((cid) => getInflatedStream(objs.get(cid))?.toString("latin1") || "")
      .join("\n");

    let curFont: Map<number, string> | undefined;
    let curX = 0;
    let curY = 0;
    const items: { page: number; x: number; y: number; text: string }[] = [];

    const tokenRe =
      /\/([A-Za-z0-9_.-]+)\s+[\d.]+\s+Tf|([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+Tm|([-\d.]+)\s+([-\d.]+)\s+T[dD]|(\((?:\\.|[^\\()])*\))\s*Tj|\[((?:[^\[\]]|\((?:\\.|[^\\()])*\))*)\]\s*TJ/g;

    for (const tok of streamText.matchAll(tokenRe)) {
      if (tok[1]) {
        curFont = pageFonts.get(tok[1]);
      } else if (tok[6] !== undefined) {
        curX = parseFloat(tok[6]);
        curY = parseFloat(tok[7]);
      } else if (tok[8] !== undefined) {
        curX += parseFloat(tok[8]);
        curY += parseFloat(tok[9]);
      } else if (tok[10]) {
        const text = decodePdfLiteral(tok[10].slice(1, -1), curFont);
        if (text) items.push({ page: pIdx + 1, x: curX, y: curY, text });
      } else if (tok[11] !== undefined) {
        let text = "";
        for (const sub of tok[11].matchAll(/\(((?:\\.|[^\\()])*)\)/g)) {
          text += decodePdfLiteral(sub[1], curFont);
        }
        if (text) items.push({ page: pIdx + 1, x: curX, y: curY, text });
      }
    }

    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const lines: ParsedLine[] = [];
    for (const it of items) {
      let line = lines.find((l) => Math.abs(l.y - it.y) <= 2);
      if (!line) {
        line = { page: it.page, y: Math.round(it.y * 10) / 10, cells: [] };
        lines.push(line);
      }
      const last = line.cells[line.cells.length - 1];
      if (last && Math.abs(last.x - it.x) < 12) {
        last.text += it.text;
      } else {
        line.cells.push({ x: Math.round(it.x * 10) / 10, text: it.text });
      }
    }

    for (const l of lines) {
      l.cells = l.cells
        .map((c) => ({ x: c.x, text: c.text.trim() }))
        .filter((c) => c.text.length > 0);
      if (l.cells.length > 0) allLines.push(l);
    }
  }

  let section: "UNSOLD" | "SALES" | null = null;
  let currentAgent: { rawCode: string; name: string } | null = null;
  const unsoldRanges: DlbPdfRange[] = [];
  const salesRanges: DlbPdfSaleRange[] = [];

  for (const l of allLines) {
    const joined = l.cells.map((c) => c.text).join(" ");
    if (
      joined.startsWith("Unsold\\Returns Total") ||
      joined.startsWith("Sales Total") ||
      joined.startsWith("Total Stock")
    ) {
      continue;
    }
    if (joined.startsWith("Unsold\\Returns")) {
      section = "UNSOLD";
      continue;
    }
    if (joined === "Sales") {
      section = "SALES";
      continue;
    }

    const agentCell = l.cells.find((c) => c.x >= 70 && c.x <= 110 && /^\d{5,6}$/.test(c.text));
    if (agentCell) {
      const nameCell = l.cells.find((c) => c.x >= 120 && c.x < 300);
      currentAgent = {
        rawCode: agentCell.text.padStart(6, "0"),
        name: nameCell?.text || "",
      };
      continue;
    }

    const startCell = l.cells.find((c) => c.x >= 350 && c.x <= 425 && /^\d{7,10}$/.test(c.text));
    const endCell = l.cells.find((c) => c.x >= 430 && c.x <= 510 && /^\d{7,10}$/.test(c.text));
    const qtyCell = l.cells.find((c) => c.x >= 520 && /^\d+$/.test(c.text));

    if (startCell && endCell && qtyCell) {
      const start = Number(startCell.text);
      const end = Number(endCell.text);
      const qty = Number(qtyCell.text);

      if (section === "UNSOLD") {
        unsoldRanges.push({
          start,
          end,
          startText: startCell.text,
          endText: endCell.text,
          qty,
        });
      } else if (section === "SALES") {
        salesRanges.push({
          rawAgentCode: currentAgent?.rawCode || "UNKNOWN",
          agentName: currentAgent?.name || "",
          start,
          end,
          startText: startCell.text,
          endText: endCell.text,
          qty,
        });
      }
    }
  }

  const pdfUnsoldTotal = unsoldRanges.reduce((s, r) => s + r.qty, 0);
  const pdfSalesTotal = salesRanges.reduce((s, r) => s + r.qty, 0);

  return {
    pageCount: pageIds.length,
    unsoldRanges,
    salesRanges,
    pdfUnsoldTotal,
    pdfSalesTotal,
  };
}

export async function fetchDlbCloseDrawVerificationData(
  dateIso: string,
  targetGameId?: string
): Promise<DlbGameReportData[]> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) {
    throw new Error("Invalid date format. Expected YYYY-MM-DD.");
  }

  const statusRes = await fetchWithDlbPortalSession(
    "drawStatus",
    `/api/DistributorDrawStatus/${encodeURIComponent(dateIso)}`,
    { accept: "application/json", timeoutMs: 10000 }
  );

  if (statusRes.statusCode < 200 || statusRes.statusCode >= 300) {
    throw new Error(`DistributorDrawStatus returned HTTP ${statusRes.statusCode}.`);
  }

  const rawStatuses = JSON.parse(statusRes.body) as RawDrawStatusRow[];
  const filteredStatuses = targetGameId
    ? rawStatuses.filter(
        (s) => (s.GameId || "").trim().toUpperCase() === targetGameId.trim().toUpperCase()
      )
    : rawStatuses;

  // Fetch & parse DistributorStock PDFs sequentially — online.dlb.lk's ASP.NET
  // ReportGenerator can collide/truncate when concurrent requests share one session.
  const results: DlbGameReportData[] = [];

  for (const ds of filteredStatuses) {
    const gameId = String(ds.GameId || "").trim().toUpperCase();
    const reportPath = `/ReportGenerator/DistributorStock/${encodeURIComponent(gameId)};${dateIso}`;
    const reportUrl = `https://online.dlb.lk${reportPath}`;
    const expectedOrdered = Number(ds.Ordered ?? 0);
    const expectedSold = Number(ds.Sold ?? 0);
    const expectedUnsold = Number(ds.UnSold ?? 0);

    let lastError = "Failed to parse PDF";
    let parsedSuccess: ReturnType<typeof parseDistributorStockPdfBuffer> | null = null;

    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const pdfRes = await fetchWithDlbPortalSession(`pdf:${gameId}`, reportPath, {
          accept: "application/pdf,*/*",
          timeoutMs: 12000,
        });
        if (pdfRes.statusCode < 200 || pdfRes.statusCode >= 300) {
          throw new Error(`HTTP ${pdfRes.statusCode}`);
        }
        const parsed = parseDistributorStockPdfBuffer(pdfRes.bodyBuffer);
        if (parsed.pdfSalesTotal === expectedSold && parsed.pdfUnsoldTotal === expectedUnsold) {
          parsedSuccess = parsed;
          break;
        }
        lastError = `Parsed totals (${parsed.pdfSalesTotal} sold / ${parsed.pdfUnsoldTotal} unsold) did not match DLB status (${expectedSold} / ${expectedUnsold})`;
        if (attempt === 2) {
          parsedSuccess = parsed;
        }
      } catch (err: unknown) {
        lastError = err instanceof Error ? err.message : "Failed to parse PDF";
      }
    }

    if (parsedSuccess && parsedSuccess.pdfSalesTotal === expectedSold && parsedSuccess.pdfUnsoldTotal === expectedUnsold) {
      results.push({
        gameId,
        gameDescription: String(ds.GameDescription || gameId).trim(),
        ordered: expectedOrdered,
        sold: expectedSold,
        unsold: expectedUnsold,
        status: String(ds.Status || "").trim(),
        confirmedUser: ds.ConfirmedUser ? String(ds.ConfirmedUser).trim() : null,
        confirmedTime: ds.ConfirmedTime ? String(ds.ConfirmedTime).trim() : null,
        stockErrors: Array.isArray(ds.StockErrors) ? ds.StockErrors.map(String) : [],
        reportUrl,
        pdfParsedOk: true,
        pageCount: parsedSuccess.pageCount,
        unsoldRanges: parsedSuccess.unsoldRanges,
        salesRanges: parsedSuccess.salesRanges,
        pdfUnsoldTotal: parsedSuccess.pdfUnsoldTotal,
        pdfSalesTotal: parsedSuccess.pdfSalesTotal,
      });
    } else if (parsedSuccess) {
      results.push({
        gameId,
        gameDescription: String(ds.GameDescription || gameId).trim(),
        ordered: expectedOrdered,
        sold: expectedSold,
        unsold: expectedUnsold,
        status: String(ds.Status || "").trim(),
        confirmedUser: ds.ConfirmedUser ? String(ds.ConfirmedUser).trim() : null,
        confirmedTime: ds.ConfirmedTime ? String(ds.ConfirmedTime).trim() : null,
        stockErrors: Array.isArray(ds.StockErrors) ? ds.StockErrors.map(String) : [],
        reportUrl,
        pdfParsedOk: false,
        pdfError: lastError,
        pageCount: parsedSuccess.pageCount,
        unsoldRanges: parsedSuccess.unsoldRanges,
        salesRanges: parsedSuccess.salesRanges,
        pdfUnsoldTotal: parsedSuccess.pdfUnsoldTotal,
        pdfSalesTotal: parsedSuccess.pdfSalesTotal,
      });
    } else {
      results.push({
        gameId,
        gameDescription: String(ds.GameDescription || gameId).trim(),
        ordered: expectedOrdered,
        sold: expectedSold,
        unsold: expectedUnsold,
        status: String(ds.Status || "").trim(),
        confirmedUser: ds.ConfirmedUser ? String(ds.ConfirmedUser).trim() : null,
        confirmedTime: ds.ConfirmedTime ? String(ds.ConfirmedTime).trim() : null,
        stockErrors: Array.isArray(ds.StockErrors) ? ds.StockErrors.map(String) : [],
        reportUrl,
        pdfParsedOk: false,
        pdfError: lastError,
        pageCount: 0,
        unsoldRanges: [],
        salesRanges: [],
        pdfUnsoldTotal: 0,
        pdfSalesTotal: 0,
      });
    }
  }

  return results;
}
