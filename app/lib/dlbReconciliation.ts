// app/lib/dlbReconciliation.ts
// Client- and server-safe types, Excel parsers, and ticket-by-ticket reconciliation
// comparing online.dlb.lk DistributorStock reports against uploaded ERP Sales & Return files.

export interface DlbPdfRange {
  start: number;
  end: number;
  startText: string;
  endText: string;
  qty: number;
}

export interface DlbPdfSaleRange extends DlbPdfRange {
  rawAgentCode: string;
  agentName: string;
}

export interface DlbGameReportData {
  gameId: string;
  gameDescription: string;
  ordered: number;
  sold: number;
  unsold: number;
  status: string;
  confirmedUser: string | null;
  confirmedTime: string | null;
  stockErrors: string[];
  reportUrl: string;
  pdfParsedOk: boolean;
  pdfError?: string;
  pageCount: number;
  unsoldRanges: DlbPdfRange[];
  salesRanges: DlbPdfSaleRange[];
  pdfUnsoldTotal: number;
  pdfSalesTotal: number;
}

export interface ErpRangeRow {
  agentCode: string | null;
  start: number;
  end: number;
  qty: number;
}

export type DiscrepancyCategory =
  | "RETURN_MISSING_ON_DLB"
  | "RETURN_EXTRA_ON_DLB"
  | "AGENT_MISMATCH"
  | "MISSING_ON_DLB_SALES"
  | "EXTRA_ON_DLB_SALES"
  | "ERP_SALES_OVERLAP";

export interface DiscrepancyItem {
  start: number;
  end: number;
  startText: string;
  endText: string;
  qty: number;
  category: DiscrepancyCategory;
  erpInfo: string;
  dlbInfo: string;
}

export type GameVerifyStatus =
  | "MATCHED"
  | "MISMATCH"
  | "OVERLAP_ONLY"
  | "NO_ERP_FILES"
  | "PDF_ERROR";

export interface GameReconciliationResult {
  gameId: string;
  gameDescription: string;
  ordered: number;
  dlbSold: number;
  dlbUnsold: number;
  dlbStatus: string;
  confirmedTime: string | null;
  stockErrors: string[];
  reportUrl: string;
  pdfParsedOk: boolean;
  pdfError?: string;
  pdfUnsoldTotal: number;
  pdfSalesTotal: number;
  hasSalesFile: boolean;
  hasReturnFile: boolean;
  salesFileName?: string;
  returnFileName?: string;
  erpSalesRawTotal: number;
  erpReturnTotal: number;
  returnDiscrepancies: DiscrepancyItem[];
  salesDiscrepancies: DiscrepancyItem[];
  erpOverlapWarnings: DiscrepancyItem[];
  summaryStatus: GameVerifyStatus;
}

function toDigitsString(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "number") return String(Math.trunc(value));
  const raw = String(value).trim();
  if (!raw) return "";
  if (/^\d+(\.\d+)?e[+-]?\d+$/i.test(raw)) {
    const n = Number(raw);
    if (!Number.isNaN(n)) return String(Math.trunc(n));
  }
  return raw.replace(/[^\d]/g, "");
}

export function normalizeDealerCodeWithConfig(
  raw: unknown,
  masterCode: string,
  aliases: Record<string, string>
): string | null {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  const normalizedMaster = masterCode.padStart(6, "0");
  if (s.includes("?")) return normalizedMaster;

  const digits = s.replace(/[^\d]/g, "");
  if (digits.length !== 5 && digits.length !== 6) return null;
  const padded = digits.padStart(6, "0");
  return aliases[padded] || padded;
}

export function parseErpSalesSheetRows(
  rows: unknown[][],
  masterCode: string,
  aliases: Record<string, string>
): ErpRangeRow[] {
  const normalizedMaster = masterCode.padStart(6, "0");
  const out: ErpRangeRow[] = [];
  const dealerRows: { end: number }[] = [];

  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const text = row.map((c) => String(c ?? "")).join(" ");
    if (text.toUpperCase().includes("TOTAL")) continue;

    const nums: number[] = [];
    for (const cell of row) {
      const digits = toDigitsString(cell);
      if (digits.length >= 7 && digits.length <= 10) {
        nums.push(Number(digits));
      }
    }

    // Gap marker (#) fills missing gap to master dealer (matches erpTransformer.ts)
    if (text.includes("#") && nums.length >= 1) {
      const nextStart = nums[0];
      const prev = dealerRows[dealerRows.length - 1];
      if (prev && nextStart - 1 >= prev.end + 1) {
        const start = prev.end + 1;
        const end = nextStart - 1;
        out.push({
          agentCode: normalizedMaster,
          start,
          end,
          qty: end - start + 1,
        });
      }
      continue;
    }

    if (nums.length >= 2) {
      const start = Math.min(nums[0], nums[1]);
      const end = Math.max(nums[0], nums[1]);
      let agent: string | null = null;
      for (const cell of row) {
        agent = normalizeDealerCodeWithConfig(cell, normalizedMaster, aliases);
        if (agent) break;
      }
      dealerRows.push({ end });
      out.push({
        agentCode: agent || normalizedMaster,
        start,
        end,
        qty: end - start + 1,
      });
    }
  }

  return out;
}

export function parseErpReturnSheetRows(
  rows: unknown[][],
  masterCode: string,
  aliases: Record<string, string>
): ErpRangeRow[] {
  const normalizedMaster = masterCode.padStart(6, "0");
  const out: ErpRangeRow[] = [];

  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const joined = row.map((c) => String(c ?? "")).join(" ").toUpperCase();
    if (joined.includes("TOTAL") || joined.includes("AGENT CODE") || joined.includes("DRAW NO")) {
      continue;
    }

    const barcodes: number[] = [];
    let smallQty: number | null = null;

    for (const cell of row) {
      const digits = toDigitsString(cell);
      if (digits.length >= 7 && digits.length <= 10) {
        barcodes.push(Number(digits));
      }
    }

    for (let i = row.length - 1; i >= 0; i--) {
      const digits = toDigitsString(row[i]);
      if (digits.length > 0 && digits.length <= 4) {
        const n = Number(digits);
        if (Number.isFinite(n) && n > 0) {
          smallQty = n;
          break;
        }
      }
    }

    if (barcodes.length >= 2) {
      const start = Math.min(barcodes[0], barcodes[1]);
      const end = Math.max(barcodes[0], barcodes[1]);
      let agent: string | null = null;
      for (const cell of row) {
        agent = normalizeDealerCodeWithConfig(cell, normalizedMaster, aliases);
        if (agent) break;
      }
      out.push({ agentCode: agent, start, end, qty: end - start + 1 });
    } else if (barcodes.length === 1 && smallQty !== null) {
      const start = barcodes[0];
      const end = start + smallQty - 1;
      let agent: string | null = null;
      for (const cell of row) {
        agent = normalizeDealerCodeWithConfig(cell, normalizedMaster, aliases);
        if (agent) break;
      }
      out.push({ agentCode: agent, start, end, qty: smallQty });
    }
  }

  return out;
}

function formatTicketNumber(n: number, padLen: number): string {
  const s = String(n);
  return s.length >= padLen ? s : s.padStart(padLen, "0");
}

function pushCompressedDiscrepancy(
  list: DiscrepancyItem[],
  ticket: number,
  padLen: number,
  category: DiscrepancyCategory,
  erpInfo: string,
  dlbInfo: string
) {
  const last = list[list.length - 1];
  if (
    last &&
    last.end + 1 === ticket &&
    last.category === category &&
    last.erpInfo === erpInfo &&
    last.dlbInfo === dlbInfo
  ) {
    last.end = ticket;
    last.endText = formatTicketNumber(ticket, padLen);
    last.qty += 1;
  } else {
    const txt = formatTicketNumber(ticket, padLen);
    list.push({
      start: ticket,
      end: ticket,
      startText: txt,
      endText: txt,
      qty: 1,
      category,
      erpInfo,
      dlbInfo,
    });
  }
}

export function reconcileGameAgainstDlbReport(params: {
  dlbGame: DlbGameReportData;
  salesRows: ErpRangeRow[];
  returnRows: ErpRangeRow[];
  hasSalesFile: boolean;
  hasReturnFile: boolean;
  salesFileName?: string;
  returnFileName?: string;
  masterCode: string;
  aliases: Record<string, string>;
}): GameReconciliationResult {
  const {
    dlbGame,
    salesRows,
    returnRows,
    hasSalesFile,
    hasReturnFile,
    salesFileName,
    returnFileName,
    masterCode,
    aliases,
  } = params;

  const erpSalesRawTotal = salesRows.reduce((s, r) => s + r.qty, 0);
  const erpReturnTotal = returnRows.reduce((s, r) => s + r.qty, 0);

  if (!dlbGame.pdfParsedOk) {
    return {
      gameId: dlbGame.gameId,
      gameDescription: dlbGame.gameDescription,
      ordered: dlbGame.ordered,
      dlbSold: dlbGame.sold,
      dlbUnsold: dlbGame.unsold,
      dlbStatus: dlbGame.status,
      confirmedTime: dlbGame.confirmedTime,
      stockErrors: dlbGame.stockErrors,
      reportUrl: dlbGame.reportUrl,
      pdfParsedOk: false,
      pdfError: dlbGame.pdfError || "Failed to parse PDF",
      pdfUnsoldTotal: 0,
      pdfSalesTotal: 0,
      hasSalesFile,
      hasReturnFile,
      salesFileName,
      returnFileName,
      erpSalesRawTotal,
      erpReturnTotal,
      returnDiscrepancies: [],
      salesDiscrepancies: [],
      erpOverlapWarnings: [],
      summaryStatus: "PDF_ERROR",
    };
  }

  if (!hasSalesFile && !hasReturnFile) {
    return {
      gameId: dlbGame.gameId,
      gameDescription: dlbGame.gameDescription,
      ordered: dlbGame.ordered,
      dlbSold: dlbGame.sold,
      dlbUnsold: dlbGame.unsold,
      dlbStatus: dlbGame.status,
      confirmedTime: dlbGame.confirmedTime,
      stockErrors: dlbGame.stockErrors,
      reportUrl: dlbGame.reportUrl,
      pdfParsedOk: true,
      pdfUnsoldTotal: dlbGame.pdfUnsoldTotal,
      pdfSalesTotal: dlbGame.pdfSalesTotal,
      hasSalesFile: false,
      hasReturnFile: false,
      erpSalesRawTotal: 0,
      erpReturnTotal: 0,
      returnDiscrepancies: [],
      salesDiscrepancies: [],
      erpOverlapWarnings: [],
      summaryStatus: "NO_ERP_FILES",
    };
  }

  // Infer expected barcode length from DLB PDF (e.g. 9 digits for "051500476" or "142000051")
  const sampleText =
    dlbGame.unsoldRanges[0]?.startText ||
    dlbGame.salesRanges[0]?.startText ||
    "";
  const padLen = sampleText.length >= 7 ? sampleText.length : 9;

  // Build ticket maps
  const erpReturnMap = new Map<number, string | null>();
  for (const r of returnRows) {
    for (let t = r.start; t <= r.end; t++) {
      erpReturnMap.set(t, r.agentCode);
    }
  }

  const dlbUnsoldSet = new Set<number>();
  for (const r of dlbGame.unsoldRanges) {
    for (let t = r.start; t <= r.end; t++) {
      dlbUnsoldSet.add(t);
    }
  }

  // Preserve ALL owners per ticket in ERP Sales so internal overlaps are surfaced
  const erpSalesOwnersMap = new Map<number, string[]>();
  for (const r of salesRows) {
    const owner = r.agentCode || masterCode.padStart(6, "0");
    for (let t = r.start; t <= r.end; t++) {
      const existing = erpSalesOwnersMap.get(t);
      if (!existing) {
        erpSalesOwnersMap.set(t, [owner]);
      } else if (!existing.includes(owner)) {
        existing.push(owner);
      }
    }
  }

  const dlbSalesMap = new Map<number, { agentCode: string; label: string }>();
  for (const r of dlbGame.salesRanges) {
    const normCode =
      normalizeDealerCodeWithConfig(r.rawAgentCode, masterCode, aliases) ||
      r.rawAgentCode;
    const label = r.agentName ? `${normCode} (${r.agentName})` : normCode;
    for (let t = r.start; t <= r.end; t++) {
      dlbSalesMap.set(t, { agentCode: normCode, label });
    }
  }

  const allTickets = new Set<number>([
    ...erpReturnMap.keys(),
    ...dlbUnsoldSet.keys(),
    ...(hasSalesFile ? erpSalesOwnersMap.keys() : []),
    ...(hasSalesFile ? dlbSalesMap.keys() : []),
  ]);

  const sortedTickets = [...allTickets].sort((a, b) => a - b);
  const returnDiscrepancies: DiscrepancyItem[] = [];
  const salesDiscrepancies: DiscrepancyItem[] = [];
  const erpOverlapWarnings: DiscrepancyItem[] = [];

  for (const t of sortedTickets) {
    const inErpReturn = erpReturnMap.has(t);
    const inDlbUnsold = dlbUnsoldSet.has(t);
    const erpOwners = erpSalesOwnersMap.get(t) || [];
    const dlbSale = dlbSalesMap.get(t);

    if (hasReturnFile && inErpReturn !== inDlbUnsold) {
      const retAgent = erpReturnMap.get(t);
      const erpInfo = inErpReturn
        ? `Return file (${retAgent || "Unassigned"})`
        : erpOwners.length > 0
          ? `Sales file (${erpOwners.join(", ")})`
          : "Not in Return file";
      const dlbInfo = inDlbUnsold
        ? "DLB Unsold\\Returns"
        : dlbSale
          ? `Sold on DLB (${dlbSale.label})`
          : "Not in DLB Unsold";
      pushCompressedDiscrepancy(
        returnDiscrepancies,
        t,
        padLen,
        inErpReturn ? "RETURN_MISSING_ON_DLB" : "RETURN_EXTRA_ON_DLB",
        erpInfo,
        dlbInfo
      );
      continue;
    }

    if (hasSalesFile && !inErpReturn && !inDlbUnsold) {
      if (erpOwners.length === 0 && dlbSale) {
        pushCompressedDiscrepancy(
          salesDiscrepancies,
          t,
          padLen,
          "EXTRA_ON_DLB_SALES",
          "Missing in Sales Excel",
          `Sold on DLB (${dlbSale.label})`
        );
      } else if (erpOwners.length > 0 && !dlbSale) {
        pushCompressedDiscrepancy(
          salesDiscrepancies,
          t,
          padLen,
          "MISSING_ON_DLB_SALES",
          `Sales Excel (${erpOwners.join(", ")})`,
          "Missing on DLB Sales"
        );
      } else if (erpOwners.length > 0 && dlbSale) {
        if (!erpOwners.includes(dlbSale.agentCode)) {
          pushCompressedDiscrepancy(
            salesDiscrepancies,
            t,
            padLen,
            "AGENT_MISMATCH",
            `Sales Excel (${erpOwners.join(", ")})`,
            `DLB (${dlbSale.label})`
          );
        } else if (erpOwners.length > 1) {
          pushCompressedDiscrepancy(
            erpOverlapWarnings,
            t,
            padLen,
            "ERP_SALES_OVERLAP",
            `Duplicate agents in Sales Excel: ${erpOwners.join(" & ")}`,
            `DLB billed (${dlbSale.label})`
          );
        }
      }
    }
  }

  let summaryStatus: GameVerifyStatus = "MATCHED";
  if (
    returnDiscrepancies.length > 0 ||
    salesDiscrepancies.length > 0 ||
    dlbGame.stockErrors.length > 0 ||
    dlbGame.pdfSalesTotal !== dlbGame.sold ||
    dlbGame.pdfUnsoldTotal !== dlbGame.unsold
  ) {
    summaryStatus = "MISMATCH";
  } else if (erpOverlapWarnings.length > 0) {
    summaryStatus = "OVERLAP_ONLY";
  }

  return {
    gameId: dlbGame.gameId,
    gameDescription: dlbGame.gameDescription,
    ordered: dlbGame.ordered,
    dlbSold: dlbGame.sold,
    dlbUnsold: dlbGame.unsold,
    dlbStatus: dlbGame.status,
    confirmedTime: dlbGame.confirmedTime,
    stockErrors: dlbGame.stockErrors,
    reportUrl: dlbGame.reportUrl,
    pdfParsedOk: true,
    pdfUnsoldTotal: dlbGame.pdfUnsoldTotal,
    pdfSalesTotal: dlbGame.pdfSalesTotal,
    hasSalesFile,
    hasReturnFile,
    salesFileName,
    returnFileName,
    erpSalesRawTotal,
    erpReturnTotal,
    returnDiscrepancies,
    salesDiscrepancies,
    erpOverlapWarnings,
    summaryStatus,
  };
}
