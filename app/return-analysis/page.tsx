// app/return-analysis/page.tsx
"use client";

import React, { useMemo, useState, useEffect, useRef } from "react";
import Link from "next/link";
import * as XLSX from "xlsx";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import {
  Printer,
  Download,
  FileText,
  CheckCircle2,
  AlertTriangle,
  Settings,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Search,
  Eye,
  SlidersHorizontal,
  Calendar,
  Layers,
  Sparkles,
  Cloud,
  Check,
  CheckSquare,
  Square,
  RotateCcw,
  Type,
  Mail,
  Send,
  Copy,
  ExternalLink,
} from "lucide-react";

import { listUploadedFilesByDate, listUploadedFilesByDateRange, UploadedFileRecord } from "../lib/uploadService";
import { listReturnUploadedFilesByDate, listReturnUploadedFilesByDateRange, ReturnUploadedFileRecord } from "../lib/returnUploadService";
import { isSpecialTenPercentLottery, getGameSafeReturnLimit } from "../lib/gameAutoSelect";
import {
  loadReturnThresholds,
  saveReturnThresholds,
  ReturnThresholdConfig,
  findLotteryInfo,
  isLotteryWaived,
} from "../lib/returnThresholdConfig";
import {
  singlishToSinhala,
  handleInputKeystroke,
  COMMON_RETURN_REASONS,
} from "../lib/singlishToSinhala";

export const ERP_GAME_MAP: Record<string, Record<string, string>> = {
  Monday: { LWM: "LMO", AKM: "AMO", SFM: "SFM", SBM: "SBM", KTM: "KPM", SPM: "SRM", VM: "DMO", SM: "JMO", WM: "WMO" },
  Tuesday: { LWA: "LWT", AKA: "ATU", SFA: "SFT", SBA: "BTU", KTT: "KPT", SPA: "SRT", VA: "DTU", SA: "JST", WA: "WTU" },
  Wednesday: { LWW: "LWW", AKW: "AWD", SFW: "SFW", SBW: "SBW", KTW: "KPW", SPW: "SWD", VW: "DWD", SW: "JSW", WW: "WWD" },
  Thursday: { LWB: "LTH", AKT: "ATH", SFT: "SFH", SBT: "SBT", KTB: "KTH", SPT: "STH", VT: "DTH", ST: "JTH", WT: "WTH" },
  Friday: { LWF: "LWF", AKF: "AFR", SFF: "SFR", SBF: "SBF", KTF: "KPF", SPF: "SRF", VF: "DFI", SF: "JFR", WF: "WFR" },
  Saturday: { LWS: "LSA", AKS: "ASA", SFS: "SFS", SBS: "SBS", KTS: "KSA", SPS: "SRS", VS: "DSA", SS: "JSA", WS: "WSA" },
  Sunday: { LWI: "LWS", AKI: "ASU", SFI: "SFU", SBI: "SSU", KTI: "KPS", SPI: "SRU", VI: "DSU", SI: "JSU", WI: "WSU" },
};

export const OFFICIAL_SINHALA_LOTTERIES = [
  "අද කෝටිපති",
  "කප්රුක",
  "ලග්න",
  "සසිරි",
  "ශනිදා",
  "සුපර් බෝල්",
  "සුපිරි ධන සම්පත",
  "ජය සම්පත",
  "වාසි",
];

export function toOfficialSinhalaLotteryName(lotteryOrGame: string): string | null {
  if (!lotteryOrGame) return null;
  const lot = findLotteryInfo(lotteryOrGame);
  if (lot) {
    switch (lot.id) {
      case "ada_kotipathi": return "අද කෝටිපති";
      case "kapruka": return "කප්රුක";
      case "lagna_wasana": return "ලග්න";
      case "sasiri": return "සසිරි";
      case "shanida": return "ශනිදා";
      case "super_ball": return "සුපර් බෝල්";
      case "supiri_dhana": return "සුපිරි ධන සම්පත";
      case "jaya_sampatha": return "ජය සම්පත";
      case "wasi": return "වාසි";
      default: return lot.sinhalaName || null;
    }
  }
  const upper = lotteryOrGame.trim().toUpperCase();
  if (/ADA|KOTIPATHI|AKS|ASA|AMO|AFR|ATH|AWD|ATU/i.test(upper)) return "අද කෝටිපති";
  if (/KAPRUKA|KTS|KSA|KPM|KPF|KTH|KPW|KPT/i.test(upper)) return "කප්රුක";
  if (/LAGNA|LWS|LSA|LMO|LWF|LTH|LWW|LWT/i.test(upper)) return "ලග්න";
  if (/SASIRI|JAYODA|JSA|SS|JMO|JST|JSW|JTH|JFR|JSU/i.test(upper)) return "සසිරි";
  if (/SHANIDA|SFS|SFM|SFT|SFH|SFR|SFU|SFA|SFW|SFF/i.test(upper)) return "ශනිදා";
  if (/SUPER|SBS|SBM|BTU|SBW|SBT|SBF|SSU|SBA|SBI/i.test(upper)) return "සුපර් බෝල්";
  if (/SUPIRI|DEVELOPMENT|SPS|SRS|SRM|SRT|SWD|STH|SRF|SRU|SPM|SPA|SPW|SPT|SPF|SPI/i.test(upper)) return "සුපිරි ධන සම්පත";
  if (/JAYA|DHANA\s*NIDHANAYA|VS|DSA|DMO|DTU|DWD|DTH|DFI|DSU|VM|VA|VW|VT|VF|VI/i.test(upper)) return "ජය සම්පත";
  if (/WASI|VASI|WS|WSA|WMO|WTU|WWD|WTH|WFR|WSU|WM|WA|WW|WT|WF|WI/i.test(upper)) return "වාසි";
  return null;
}

export function extractFileReturnQuantity(cells: (string | number | boolean | null)[][]): number {
  if (!cells || cells.length === 0) return 0;

  // 1. Search for explicit TOTAL / GRAND TOTAL row
  for (let i = cells.length - 1; i >= 0; i--) {
    const row = cells[i];
    if (!row) continue;
    const isTotalRow = row.some((c) => {
      const s = String(c ?? "").trim().toUpperCase();
      return s === "TOTAL" || s === "GRAND TOTAL" || s.startsWith("TOTAL ") || s.includes("GRAND TOTAL");
    });
    if (isTotalRow) {
      for (let j = row.length - 1; j >= 0; j--) {
        const val = Number(String(row[j] ?? "").replace(/,/g, "").trim());
        if (Number.isFinite(val) && val > 0) {
          return val;
        }
      }
    }
  }

  // 2. Search for DRAW NO header line that carries total quantity
  for (let i = 0; i < Math.min(cells.length, 10); i++) {
    const row = cells[i];
    if (!row) continue;
    const hasDrawHeader = row.some((c) => String(c ?? "").toUpperCase().includes("DRAW NO"));
    if (hasDrawHeader) {
      for (let j = row.length - 1; j >= 0; j--) {
        const val = Number(String(row[j] ?? "").replace(/,/g, "").trim());
        if (Number.isFinite(val) && val > 0) {
          return val;
        }
      }
    }
  }

  // 3. Fallback: sum of all agent return rows (any row with 5-6 digit dealer code and numeric qty)
  let sum = 0;
  for (const row of cells) {
    if (!row || row.length === 0) continue;
    if (row.some((c) => String(c ?? "").toUpperCase().includes("TOTAL"))) continue;

    const hasDealer = row.some((c) => {
      const digits = String(c ?? "").replace(/\D/g, "");
      return digits.length === 5 || digits.length === 6;
    });
    if (!hasDealer) continue;

    for (let j = row.length - 1; j >= 0; j--) {
      const s = String(row[j] ?? "").replace(/,/g, "").trim();
      const n = Number(s);
      if (Number.isFinite(n) && n > 0 && n <= 100000 && /^\d+$/.test(s)) {
        sum += n;
        break;
      }
    }
  }
  return sum;
}

type SaleRow = {
  agentCode: string;
  qty: number;
  agentName?: string;
  fromN?: number;
  toN?: number;
};

type AgentResultRow = {
  rank: number;
  agentCode: string;
  agentName?: string;
  salesQty: number;
  returnQty: number;
  actualSales: number;
  returnPct: number;
  isUnassigned?: boolean;
};

type ParsedSalesFile = {
  lottery: string | null;
  fileName: string;
  rows: SaleRow[];
};

type ParsedReturnFile = {
  lottery: string | null;
  fileName: string;
  totalQty: number;
  agentReturns: { agentCode: string; qty: number; agentName?: string }[];
  unassignedReturns: { fromN: number; toN: number; qty: number }[];
};

function normalizeAgentCode(raw: unknown): string {
  const s = String(raw ?? "").trim();
  const digits = s.replace(/\D/g, "");
  if (digits.length >= 4 && digits.length <= 6) return digits.padStart(6, "0");
  if (digits.length === 0) return s;
  return digits;
}

function toNumber(v: unknown): number {
  const n = Number(String(v ?? "").toString().replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : 0;
}

function isLikelyHeaderCell(v: unknown): boolean {
  const s = String(v ?? "").toUpperCase();
  return (
    s.includes("AGENT") ||
    s.includes("CODE") ||
    s.includes("NAME") ||
    s.includes("QTY") ||
    s.includes("FROM") ||
    s.includes("TO") ||
    s.includes("TOTAL") ||
    s.includes("SUMMARY") ||
    s.includes("LOTTERY") ||
    s.includes("BOARD")
  );
}

async function readSheet2D(file: File): Promise<(string | number | boolean | null)[][]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array" });
  const wsName = wb.SheetNames[0];
  const ws = wb.Sheets[wsName];
  return XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" }) as (string | number | boolean | null)[][];
}

function parseSales(data2d: (string | number | boolean | null)[][]): SaleRow[] {
  const rows: SaleRow[] = [];
  let agentCol = 0;
  let nameCol = 1;
  let fromCol = 2;
  let toCol = 3;
  let qtyCol = 4;
  let startRow = 0;

  for (let rIdx = 0; rIdx < Math.min(15, data2d.length); rIdx++) {
    const row = data2d[rIdx];
    if (!row) continue;
    let foundName = -1;
    let foundAgent = -1;
    let foundFrom = -1;
    let foundTo = -1;
    let foundQty = -1;
    for (let c = 0; c < row.length; c++) {
      const txt = String(row[c] ?? "").trim().toUpperCase();
      if (txt === "AGENT CODE" || txt === "AGENTCODE" || txt === "DEALER") foundAgent = c;
      else if (txt === "NAME" || txt === "AGENT NAME") foundName = c;
      else if (txt === "FROM") foundFrom = c;
      else if (txt === "TO") foundTo = c;
      else if (txt === "QTY" || txt.startsWith("QTY")) foundQty = c;
    }
    if (foundQty !== -1 && (foundAgent !== -1 || foundName !== -1)) {
      agentCol = foundAgent !== -1 ? foundAgent : foundName;
      nameCol = foundName !== -1 && foundName !== agentCol ? foundName : agentCol + 1;
      if (foundFrom !== -1) fromCol = foundFrom;
      if (foundTo !== -1) toCol = foundTo;
      qtyCol = foundQty;
      startRow = rIdx + 1;
      break;
    }
  }

  for (let i = startRow; i < data2d.length; i++) {
    const r = data2d[i];
    if (!r || r.length === 0) continue;
    if (
      r.some((c) => {
        const u = String(c ?? "").trim().toUpperCase();
        return u === "TOTAL" || u === "GRAND TOTAL" || u.startsWith("TOTAL ");
      })
    ) {
      continue;
    }

    const cAgent = r[agentCol];
    const cName = r[nameCol];
    const cQty = r[qtyCol];
    if (isLikelyHeaderCell(cAgent) || isLikelyHeaderCell(cName)) continue;
    const agentCode = normalizeAgentCode(cAgent);
    const agentName = String(cName ?? "").trim();
    const qty = toNumber(cQty);
    if (!agentCode || !qty || qty <= 0) continue;
    const upper = agentCode.toUpperCase();
    if (upper === "NAME" || upper === "TOTAL") continue;

    const fromDigits = String(r[fromCol] ?? "").replace(/\D/g, "");
    const toDigits = String(r[toCol] ?? "").replace(/\D/g, "");
    const fromN = fromDigits ? Number(fromDigits) : undefined;
    const toN = toDigits ? Number(toDigits) : undefined;

    rows.push({
      agentCode,
      qty,
      agentName: agentName || undefined,
      fromN: Number.isFinite(fromN) ? fromN : undefined,
      toN: Number.isFinite(toN) ? toN : undefined,
    });
  }
  return rows;
}

export const DISTRICT_SINHALA_MAP: Record<string, string> = {
  KANDY: "මහනුවර",
  COLOMBO: "කොළඹ",
  GALLE: "ගාල්ල",
  KURUNEGALA: "කුරුණෑගල",
  MATARA: "මාතර",
  GAMPAHA: "ගම්පහ",
  KALUTARA: "කළුතර",
  KEGALLE: "කෑගල්ල",
  RATNAPURA: "රත්නපුර",
  BADULLA: "බදුල්ල",
  ANURADHAPURA: "අනුරාධපුර",
  POLONNARUWA: "පොළොන්නරුව",
  JAFFNA: "යාපනය",
  TRINCOMALEE: "ත්‍රිකුණාමලය",
  BATTICALOA: "මඩකලපුව",
  AMPARA: "අම්පාර",
  PUTTALAM: "පුත්තලම",
  "NUWARA ELIYA": "නුවරඑළිය",
  MONARAGALA: "මොනරාගල",
  MATALE: "මාතලේ",
  HAMBANTOTA: "හම්බන්තොට",
  VAWUNIYA: "වවුනියාව",
  MANNAR: "මන්නාරම",
  KILINOCHCHI: "කිලිනොච්චිය",
  MULLAITIVU: "මුලතිව්",
};

export function toSinhalaDistrict(dist: string): string {
  if (!dist) return "මහනුවර";
  const clean = dist.trim().toUpperCase();
  return DISTRICT_SINHALA_MAP[clean] || dist;
}

export function toSinhalaAgentName(name: string, code?: string): string {
  if (!name && code === "030409") return "එස් ඩබ් ඕ සිල්වා";
  const upper = (name || "").trim().toUpperCase();
  if (upper.includes("OSMAN DE SILVA") || upper.includes("OSMAN") || code === "030409") {
    return "එස් ඩබ් ඕ සිල්වා";
  }
  return name || "එස් ඩබ් ඕ සිල්වා";
}

export function toSinhalaReason(rawReason: string): string {
  if (!rawReason) return "";
  const upper = rawReason.trim().toUpperCase();
  if (upper.includes("RAIN") || upper.includes("ABSENT")) {
    return "අයහපත් කාලගුණය (වැසි) / අලෙවි නියෝජිතයින් නොපැමිණීම";
  }
  return rawReason;
}

/**
 * Detects which of the 9 official lotteries a return file or record corresponds to.
 * When sheet content (`sheetData`) is provided, explicit lottery names inside the sheet
 * take precedence over external gameId/fileName metadata (since ERP codes like JMO/SRM/DMO
 * or JTH/STH/DTH may differ from the actual sheet header).
 */
export function detectLotteryFromMetadata(meta: {
  gameName?: string;
  gameId?: string;
  fileName?: string;
  sheetData?: (string | number | boolean | null)[][];
}): string | null {
  const matchFullLotteryName = (text: string): string | null => {
    const upper = text.toUpperCase();
    if (/JAYA[\s_\-]+SAMPATH/i.test(upper) || text.includes("ජය සම්පත")) return "ජය සම්පත";
    if (/SUPIRI[\s_\-]+DHANA|DHANA[\s_\-]+SAMPATH|DEVELOPMENT[\s_\-]+FORTUNE/i.test(upper) || text.includes("සුපිරි ධන සම්පත")) return "සුපිරි ධන සම්පත";
    if (/ADA[\s_\-]+KOTIP[AH]?T[H]?I|KOTIPATHI|KOTIPTHI|KOTIPATI/i.test(upper) || text.includes("අද කෝටිපති")) return "අද කෝටිපති";
    if (/KOTI[\s_\-]+KAPRUKA|KAPRUKA/i.test(upper) || text.includes("කප්රුක")) return "කප්රුක";
    if (/LAGNA[\s_\-]+WASANA|LAGNA[\s_\-]+VASANA|\bLAGNA\b/i.test(upper) || text.includes("ලග්න")) return "ලග්න";
    if (/SHANIDA[\s_\-]+FORTUNE|SATURDAY[\s_\-]+FORTUNE|\bSHANIDA\b/i.test(upper) || text.includes("ශනිදා")) return "ශනිදා";
    if (/SUPP?ER[\s_\-]*BALL/i.test(upper) || text.includes("සුපර් බෝල්")) return "සුපර් බෝල්";
    if (/SASIRI|\bJAYODA\b/i.test(upper) || text.includes("සසිරි") || text.includes("ජයෝදා")) return "සසිරි";
    if (/DHANA[\s_\-]+NIDHANAYA|DHANA[\s_\-]+NIDANA|\bWAA?SI\b|\bVAA?SI\b/i.test(upper) || text.includes("වාසි") || text.includes("ධන නිධානය")) return "වාසි";
    return null;
  };

  // 1. If sheetData is present, check explicit full lottery names inside the sheet FIRST
  if (meta.sheetData && meta.sheetData.length > 0) {
    const sheetTop = meta.sheetData
      .slice(0, 25)
      .map((r) => (r || []).map((c) => String(c ?? "").trim()).join(" "))
      .join(" ");
    const fromSheetName = matchFullLotteryName(sheetTop);
    if (fromSheetName) return fromSheetName;
  }

  // 2. Fallback to gameId / gameName / fileName
  const direct = toOfficialSinhalaLotteryName(meta.gameId || meta.gameName || meta.fileName || "");
  if (direct) return direct;

  const candidates: string[] = [];
  if (meta.gameName) candidates.push(meta.gameName);
  if (meta.gameId) candidates.push(meta.gameId);
  if (meta.fileName) candidates.push(meta.fileName);

  if (meta.sheetData && meta.sheetData.length > 0) {
    const topRows = meta.sheetData.slice(0, 25);
    for (const r of topRows) {
      if (!r) continue;
      const joined = r.map((c) => String(c ?? "").trim()).join(" ");
      if (joined) candidates.push(joined);
    }
  }

  const combined = candidates.join(" ").toUpperCase();

  const fromFull = matchFullLotteryName(combined);
  if (fromFull) return fromFull;

  // 3. Exact word / code token matching
  const hasToken = (pattern: string) =>
    new RegExp(`(?:^|[^A-Z])(${pattern})(?:[^A-Z]|$)`, "i").test(combined);

  if (hasToken("AMO|ATU|AWD|ATH|AFR|ASA|ASU|AKM|AKA|AKW|AKT|AKF|AKS|AKI")) return "අද කෝටිපති";
  if (hasToken("KPM|KPT|KPW|KTH|KPF|KSA|KPS|KTM|KTT|KTW|KTB|KTF|KTS|KTI")) return "කප්රුක";
  if (hasToken("LMO|LWT|LWW|LTH|LWF|LSA|LWS|LWM|LWA|LWW|LWB|LWF|LWS|LWI")) return "ලග්න";
  if (hasToken("SFM|SFT|SFH|SFR|SFS|SFU|SFA|SFW|SFF")) return "ශනිදා";
  if (hasToken("SBM|BTU|SBW|SBT|SBF|SBS|SSU|SBA|SBI")) return "සුපර් බෝල්";
  if (hasToken("SRM|SRT|SWD|STH|SRF|SRS|SRU|SPM|SPA|SPW|SPT|SPF|SPS|SPI")) return "සුපිරි ධන සම්පත";
  if (hasToken("JS|JSM")) return "ජය සම්පත";
  if (hasToken("JMO|JST|JSW|JTH|JFR|JSA|JSU|SM|SA|SW|ST|SF|SS|SI")) return "සසිරි";
  if (hasToken("DMO|DTU|DWD|DTH|DFI|DSA|DSU|WMO|WTU|WWD|WTH|WFR|WSA|WSU|VM|VA|VW|VT|VF|VS|VI|WM|WA|WW|WT|WF|WS|WI")) return "වාසි";

  return null;
}

export type DetailedReturnParseResult = {
  lottery: string | null;
  distributorCode: string | null;
  distributorName: string | null;
  district: string | null;
  reason: string | null;
  totalQty: number;
  agentReturns: { agentCode: string; qty: number; agentName?: string }[];
  unassignedReturns?: { fromN: number; toN: number; qty: number }[];
};

export function parseReturnSheetDetailed(
  data2d: (string | number | boolean | null)[][],
  fileMeta?: { fileName?: string; gameId?: string; gameName?: string }
): DetailedReturnParseResult {
  const lottery = detectLotteryFromMetadata({
    ...fileMeta,
    sheetData: data2d,
  });

  let distributorCode: string | null = null;
  let distributorName: string | null = null;
  let district: string | null = null;
  let reason: string | null = null;
  let detectedTotal: number = 0;

  // 1. Inspect Header Rows (first 25 rows) for distributor metadata
  for (let r = 0; r < Math.min(25, data2d.length); r++) {
    const row = data2d[r];
    if (!row) continue;
    const rowStr = row.map((c) => String(c ?? "").trim()).join(" ");

    // Look for cells like ['CODE', ':', '030409']
    for (let c = 0; c < row.length; c++) {
      const cell = String(row[c] ?? "").trim().toUpperCase();
      if ((cell === "CODE" || cell === "DEALER CODE" || cell === "DISTRIBUTOR CODE") && c + 1 < row.length) {
        for (let k = c + 1; k < row.length; k++) {
          const val = String(row[k] ?? "").trim().replace(/[^\d]/g, "");
          if (val.length >= 4 && val.length <= 6) {
            distributorCode = val.padStart(6, "0");
            break;
          }
        }
      }
      if ((cell === "NAME" || cell === "DISTRIBUTOR") && c + 1 < row.length) {
        for (let k = c + 1; k < row.length; k++) {
          const val = String(row[k] ?? "").trim();
          if (val && val !== ":" && val !== "-" && val.toUpperCase() !== "FROM") {
            distributorName = val;
            break;
          }
        }
      }
      if (cell === "DISTRICT" && c + 1 < row.length) {
        for (let k = c + 1; k < row.length; k++) {
          const val = String(row[k] ?? "").trim();
          if (val && val !== ":" && val !== "-") {
            district = val;
            break;
          }
        }
      }
      if ((cell === "RESON" || cell === "REASON") && c + 1 < row.length) {
        for (let k = c + 1; k < row.length; k++) {
          const val = String(row[k] ?? "").trim();
          if (val && val !== ":" && val !== "-") {
            reason = val;
            break;
          }
        }
      }
    }

    // Pattern matching e.g. "S.W OSMAN DE SILVA(030409) KANDY"
    const nameCodeMatch = rowStr.match(/([A-Za-z\s.]+)\((\d{4,6})\)\s*([A-Za-z\s]+)?/i);
    if (nameCodeMatch) {
      if (!distributorName) distributorName = nameCodeMatch[1].trim();
      if (!distributorCode) distributorCode = nameCodeMatch[2].padStart(6, "0");
      if (nameCodeMatch[3] && !district) district = nameCodeMatch[3].trim();
    }
  }

  // 2. Identify Column Layout for Agents and Quantities
  let headerRowIdx = -1;
  let agentColIdx = 1;
  let fromColIdx = 2;
  let toColIdx = 7;
  let qtyColIdx = 8;
  let nameColIdx = -1;

  for (let r = 0; r < Math.min(30, data2d.length); r++) {
    const row = data2d[r];
    if (!row) continue;
    let foundAgent = -1;
    let foundFrom = -1;
    let foundTo = -1;
    let foundQty = -1;
    let foundName = -1;

    for (let c = 0; c < row.length; c++) {
      const txt = String(row[c] ?? "").trim().toUpperCase();
      if (txt === "AGENT CODE" || txt === "AGENTCODE" || txt === "AGENT NO" || txt === "DEALER") {
        foundAgent = c;
      } else if (txt === "NAME" || txt === "AGENT NAME") {
        foundName = c;
      } else if (txt === "FROM") {
        foundFrom = c;
      } else if (txt === "TO") {
        foundTo = c;
      } else if (txt === "QTY" || txt.startsWith("QTY")) {
        foundQty = c;
      }
    }

    if ((foundAgent !== -1 || foundName !== -1) && foundQty !== -1) {
      headerRowIdx = r;
      agentColIdx = foundAgent !== -1 ? foundAgent : foundName;
      if (foundFrom !== -1) fromColIdx = foundFrom;
      if (foundTo !== -1) toColIdx = foundTo;
      qtyColIdx = foundQty;
      if (foundName !== -1 && foundAgent !== -1) nameColIdx = foundName;
      break;
    }
  }

  // 3. Extract Rows
  const agentReturns: { agentCode: string; qty: number; agentName?: string }[] = [];
  const unassignedReturns: { fromN: number; toN: number; qty: number }[] = [];
  let calculatedSum = 0;
  const startRow = headerRowIdx !== -1 ? headerRowIdx + 1 : 0;

  for (let r = startRow; r < data2d.length; r++) {
    const row = data2d[r];
    if (!row || row.length === 0) continue;

    // Detect Total Row
    const isTotal = row.some((c) => {
      const u = String(c ?? "").trim().toUpperCase();
      return u === "TOTAL" || u === "GRAND TOTAL" || u.startsWith("TOTAL ");
    });
    if (isTotal) {
      for (let c = row.length - 1; c >= 0; c--) {
        const n = toNumber(row[c]);
        if (n > 0) {
          detectedTotal = n;
          break;
        }
      }
      continue;
    }

    // Skip DRAW NO summary header rows
    if (row.some((c) => String(c ?? "").toUpperCase().includes("DRAW NO"))) {
      continue;
    }

    const cAgent = row[agentColIdx];
    const cQty = row[qtyColIdx];
    const cName = nameColIdx !== -1 ? row[nameColIdx] : undefined;

    if (isLikelyHeaderCell(cAgent)) continue;

    const qty = toNumber(cQty);
    if (!qty || qty <= 0) continue;

    const rawAgentStr = String(cAgent ?? "").trim();
    const agentCode = rawAgentStr ? normalizeAgentCode(cAgent) : "";
    const upper = agentCode.toUpperCase();

    if (upper === "NAME" || upper === "TOTAL" || upper === "CODE") continue;

    if (!agentCode) {
      const fromDigits = String(row[fromColIdx] ?? "").replace(/\D/g, "");
      const toDigits = String(row[toColIdx] ?? "").replace(/\D/g, "");
      const fromN = fromDigits ? Number(fromDigits) : 0;
      const toN = toDigits ? Number(toDigits) : 0;
      if (headerRowIdx !== -1 || fromN > 0 || toN > 0) {
        unassignedReturns.push({ fromN, toN, qty });
        calculatedSum += qty;
      }
      continue;
    }

    agentReturns.push({
      agentCode,
      qty,
      agentName: cName ? String(cName).trim() : undefined,
    });
    calculatedSum += qty;
  }

  const finalTotal = detectedTotal > 0 ? detectedTotal : calculatedSum;

  return {
    lottery,
    distributorCode,
    distributorName,
    district,
    reason,
    totalQty: finalTotal,
    agentReturns,
    unassignedReturns,
  };
}

function formatDateYYYYMMDD(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getWeekRange(dateStr: string): { start: string; end: string } {
  if (!dateStr) return { start: "", end: "" };
  const parts = dateStr.split("-").map(Number);
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  const day = d.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(d);
  monday.setDate(d.getDate() + diffToMonday);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return {
    start: formatDateYYYYMMDD(monday),
    end: formatDateYYYYMMDD(sunday),
  };
}

function getMonthRange(dateStr: string): { start: string; end: string } {
  if (!dateStr) return { start: "", end: "" };
  const parts = dateStr.split("-").map(Number);
  const year = parts[0];
  const monthIdx = parts[1] - 1;
  const firstDay = new Date(year, monthIdx, 1);
  const lastDay = new Date(year, monthIdx + 1, 0);
  return {
    start: formatDateYYYYMMDD(firstDay),
    end: formatDateYYYYMMDD(lastDay),
  };
}

function getSinhalaDateParts(isoDateStr: string) {
  if (!isoDateStr) return { year: "2026", month: "....................", day: "............." };
  const parts = isoDateStr.split("-");
  if (parts.length < 3) return { year: "2026", month: "....................", day: "............." };
  const y = parts[0];
  const mNum = parseInt(parts[1], 10);
  const d = parts[2];
  const sinhalaMonths = [
    "ජනවාරි", "පෙබරවාරි", "මාර්තු", "අප්‍රේල්", "මැයි", "ජූනි",
    "ජූලි", "අගෝස්තු", "සැප්තැම්බර්", "ඔක්තෝබර්", "නොවැම්බර්", "දෙසැම්බර්"
  ];
  const month = sinhalaMonths[mNum - 1] || "....................";
  return { year: y, month, day: d };
}

function downloadAllAsExcel(
  filename: string,
  meta: { date: string; mode: string; dateRange: string },
  rows: AgentResultRow[],
  totals: {
    uniqueAgents: number;
    totalSalesQty: number;
    totalReturnQty: number;
    overallReturnPct: number;
  }
) {
  const wb = XLSX.utils.book_new();
  const headerMeta = [
    ["Report Mode", meta.mode.toUpperCase()],
    ["Base Date", meta.date],
    ["Date Range", meta.dateRange],
    ["Unique Agents", totals.uniqueAgents],
    ["Total Sales Qty", totals.totalSalesQty],
    ["Total Return Qty", totals.totalReturnQty],
    ["Overall Return %", Number(totals.overallReturnPct.toFixed(2))],
    [],
  ];
  const exportRows = rows.map((r) => ({
    Rank: r.rank,
    AgentCode: r.agentCode,
    AgentName: r.agentName ?? "",
    SalesQty: r.salesQty,
    ReturnQty: r.returnQty,
    ActualSales: r.actualSales,
    ReturnPct: Number(r.returnPct.toFixed(2)),
  }));
  const ws = XLSX.utils.aoa_to_sheet(headerMeta);
  XLSX.utils.sheet_add_json(ws, exportRows, { origin: "A9" });
  XLSX.utils.book_append_sheet(wb, ws, "Agent Returns Summary");
  XLSX.writeFile(wb, filename);
}

function downloadAllAsPdf(
  filename: string,
  meta: { date: string; mode: string; dateRange: string },
  rows: AgentResultRow[],
  totals: {
    uniqueAgents: number;
    totalSalesQty: number;
    totalReturnQty: number;
    overallReturnPct: number;
  }
) {
  const doc = new jsPDF({ orientation: "p", unit: "mm", format: "a4" });
  const marginX = 14;
  let y = 18;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("Lottery Sales vs Returns Report", marginX, y);
  y += 8;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text(`Report Mode: ${meta.mode.toUpperCase()}    Range: ${meta.dateRange}`, marginX, y);
  y += 8;
  doc.setDrawColor(220);
  doc.setFillColor(245, 246, 248);
  doc.roundedRect(marginX, y, 182, 18, 3, 3, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("Overall Summary", marginX + 4, y + 6);
  doc.setFont("helvetica", "normal");
  doc.text(`Total Sales Qty: ${totals.totalSalesQty}`, marginX + 4, y + 12);
  doc.text(`Total Return Qty: ${totals.totalReturnQty}`, marginX + 70, y + 12);
  doc.text(`Overall Return %: ${totals.overallReturnPct.toFixed(2)}%`, marginX + 140, y + 12);
  y += 26;
  autoTable(doc, {
    startY: y,
    head: [["Rank", "Agent Code", "Agent Name", "Sales Qty", "Return Qty", "Actual Sales", "Return %"]],
    body: rows.map((r) => [
      r.rank,
      r.agentCode,
      r.agentName ?? "",
      r.salesQty,
      r.returnQty,
      r.actualSales,
      `${r.returnPct.toFixed(2)}%`,
    ]),
    styles: { font: "helvetica", fontSize: 9, cellPadding: 2, overflow: "linebreak" },
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: "bold" },
    alternateRowStyles: { fillColor: [245, 246, 248] },
    margin: { left: marginX, right: marginX },
  });
  doc.save(filename);
}

function todayKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export default function ReturnAnalysisPage() {
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    if (typeof window !== "undefined") {
      const q = new URLSearchParams(window.location.search).get("date");
      if (q) return q;
      const cached = localStorage.getItem("dlb_selected_date");
      if (cached) return cached;
    }
    return todayKey();
  });
  const [reportMode, setReportMode] = useState<"daily" | "weekly" | "monthly">("daily");
  const [returnThreshold, setReturnThreshold] = useState<number>(5);
  const [thresholdConfig, setThresholdConfig] = useState<ReturnThresholdConfig | undefined>(undefined);
  const [excludeWaivedLotteries, setExcludeWaivedLotteries] = useState<boolean>(true);
  const [isSavingThresholdCloud, setIsSavingThresholdCloud] = useState<boolean>(false);
  const [thresholdCloudSuccess, setThresholdCloudSuccess] = useState<boolean>(false);

  // Sync date from URL search params on mount or change
  useEffect(() => {
    if (typeof window !== "undefined") {
      const q = new URLSearchParams(window.location.search).get("date");
      if (q && q !== selectedDate) {
        setSelectedDate(q);
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined" && selectedDate) {
      localStorage.setItem("dlb_selected_date", selectedDate);
    }
  }, [selectedDate]);

  // Load cloud-saved threshold on mount & listen for updates
  useEffect(() => {
    let mounted = true;
    loadReturnThresholds()
      .then((cfg) => {
        if (!mounted) return;
        setThresholdConfig(cfg);
        if (typeof cfg.defaultThreshold === "number" && cfg.defaultThreshold > 0) {
          setReturnThreshold(cfg.defaultThreshold);
        }
      })
      .catch((err) => console.warn("Failed loading cloud thresholds in return-analysis:", err));

    const handleThresholdUpdate = (e: Event) => {
      const detail = (e as CustomEvent<ReturnThresholdConfig>).detail;
      if (detail && mounted) {
        setThresholdConfig(detail);
        if (typeof detail.defaultThreshold === "number") {
          setReturnThreshold(detail.defaultThreshold);
        }
      }
    };
    window.addEventListener("dlb-thresholds-updated", handleThresholdUpdate);

    return () => {
      mounted = false;
      window.removeEventListener("dlb-thresholds-updated", handleThresholdUpdate);
    };
  }, []);

  async function handleThresholdChange(val: number) {
    setReturnThreshold(val);
    if (val > 0) {
      setIsSavingThresholdCloud(true);
      setThresholdCloudSuccess(false);
      try {
        await saveReturnThresholds({ defaultThreshold: val });
        setThresholdCloudSuccess(true);
        setTimeout(() => setThresholdCloudSuccess(false), 2500);
      } catch (err) {
        console.warn("Could not save threshold to cloud:", err);
      } finally {
        setIsSavingThresholdCloud(false);
      }
    }
  }

  const [showOnlyExceeded, setShowOnlyExceeded] = useState<boolean>(false);
  const [downloadFormat, setDownloadFormat] = useState<"excel" | "pdf">("excel");

  // Multi uploads
  const [salesFiles, setSalesFiles] = useState<File[]>([]);
  const [returnFiles, setReturnFiles] = useState<File[]>([]);

  // Parsed per-file datasets (used for waived-lottery filtering, highest-volume name resolution & agent aggregation)
  const [parsedSalesDatasets, setParsedSalesDatasets] = useState<ParsedSalesFile[]>([]);
  const [parsedReturnDatasets, setParsedReturnDatasets] = useState<ParsedReturnFile[]>([]);

  // Results & status
  const [excludedAgents, setExcludedAgents] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState<boolean>(false);

  // Database files state
  const [dbErpFiles, setDbErpFiles] = useState<UploadedFileRecord[]>([]);
  const [dbReturnFiles, setDbReturnFiles] = useState<ReturnUploadedFileRecord[]>([]);
  const [isLoadingDbFiles, setIsLoadingDbFiles] = useState<boolean>(false);
  const [isFetchingSaved, setIsFetchingSaved] = useState<boolean>(false);

  // Active / Selected Agent for Letter Preview
  const [selectedAgent, setSelectedAgent] = useState<AgentResultRow | null>(null);
  const [isDownloadingLetter, setIsDownloadingLetter] = useState<boolean>(false);
  const [showRightPanel, setShowRightPanel] = useState<boolean>(false);
  const [rightPanelTab, setRightPanelTab] = useState<"styling" | "fields" | "data">("styling");

  // Customizable Letter Metadata
  const [letterAgentName, setLetterAgentName] = useState<string>("එස් ඩබ් ඕ සිල්වා");
  const [letterAgentCode, setLetterAgentCode] = useState<string>("030409");
  const [letterAddressLine1, setLetterAddressLine1] = useState<string>("අංක 204,");
  const [letterAddressLine2, setLetterAddressLine2] = useState<string>("මධ්‍යම වෙළඳපොල,");
  const [letterDistrict, setLetterDistrict] = useState<string>("මහනුවර");
  const [letterOfficerName, setLetterOfficerName] = useState<string>("රුමේෂ් බණ්ඩාර");
  const [letterReason, setLetterReason] = useState<string>("");
  const [showDigitalSignatures, setShowDigitalSignatures] = useState<boolean>(true);

  // Email Dispatch State (Target: rumeshdlb@gmail.com, CC: mou@dlb.lk)
  const [showEmailModal, setShowEmailModal] = useState<boolean>(false);
  const [emailTo, setEmailTo] = useState<string>("rumeshdlb@gmail.com");
  const [emailCc, setEmailCc] = useState<string>("mou@dlb.lk");
  const [copyEmailSuccess, setCopyEmailSuccess] = useState<boolean>(false);

  // Singlish phonetic auto-translation for Reason input
  const [enableSinglish, setEnableSinglish] = useState<boolean>(true);

  // Document Styling & Layout Customization (Optimized for 1-Page A4 Sheet Fit)
  const [docFontSize, setDocFontSize] = useState<number>(11.5);
  const [docFontFamily, setDocFontFamily] = useState<"serif" | "sans" | "mono">("serif");
  const [docLineHeight, setDocLineHeight] = useState<number>(1.36);
  const [docPaddingX, setDocPaddingX] = useState<number>(34);
  const [docPaddingY, setDocPaddingY] = useState<number>(26);
  const [docSectionSpacing, setDocSectionSpacing] = useState<number>(8);
  const [sigScale, setSigScale] = useState<number>(135);
  const [sigOffsetY, setSigOffsetY] = useState<number>(-42);
  const [sigTopSpace, setSigTopSpace] = useState<number>(6);
  const [stampScale, setStampScale] = useState<number>(140);
  const [stampRotation, setStampRotation] = useState<number>(-1);
  const [officerSigSpace, setOfficerSigSpace] = useState<number>(14);
  const [approvalSpace, setApprovalSpace] = useState<number>(16);

  // Auto-save & hydration tracker
  const isStylesHydratedRef = useRef<boolean>(false);
  const [styleSavedNotice, setStyleSavedNotice] = useState<boolean>(false);

  const docFontFamilyValue = useMemo(() => {
    if (docFontFamily === "sans") {
      return "'Noto Sans Sinhala', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    }
    if (docFontFamily === "mono") {
      return "'Courier New', Courier, monospace";
    }
    return "'Noto Serif Sinhala', 'Times New Roman', Georgia, serif";
  }, [docFontFamily]);

  // 1. Hydrate saved styles from localStorage on initial mount
  useEffect(() => {
    try {
      if (typeof window !== "undefined") {
        const savedV3 = localStorage.getItem("dlb_doc_styles_v3");
        const savedV2 = localStorage.getItem("dlb_doc_styles_v2");
        const savedV1 = localStorage.getItem("dlb_doc_styles_v1");
        const saved = savedV3 || savedV2 || savedV1;
        if (saved) {
          const p = JSON.parse(saved);
          if (typeof p.docFontSize === "number") setDocFontSize(p.docFontSize);
          if (["serif", "sans", "mono"].includes(p.docFontFamily)) setDocFontFamily(p.docFontFamily);
          if (typeof p.docLineHeight === "number") setDocLineHeight(p.docLineHeight);
          if (savedV3 && typeof p.docPaddingX === "number") {
            setDocPaddingX(p.docPaddingX);
          } else {
            setDocPaddingX(Math.max(34, typeof p.docPaddingX === "number" ? p.docPaddingX : 34));
          }
          if (savedV3 && typeof p.docPaddingY === "number") {
            setDocPaddingY(p.docPaddingY);
          } else {
            setDocPaddingY(Math.max(26, typeof p.docPaddingY === "number" ? p.docPaddingY : 26));
          }
          if (typeof p.docSectionSpacing === "number") setDocSectionSpacing(p.docSectionSpacing);
          if (typeof p.sigScale === "number") setSigScale(p.sigScale);
          if ((savedV3 || savedV2) && typeof p.sigOffsetY === "number") {
            setSigOffsetY(p.sigOffsetY);
          } else {
            setSigOffsetY(-42);
          }
          if ((savedV3 || savedV2) && typeof p.sigTopSpace === "number") {
            setSigTopSpace(p.sigTopSpace);
          } else {
            setSigTopSpace(6);
          }
          if (typeof p.stampScale === "number") setStampScale(p.stampScale);
          if (typeof p.stampRotation === "number") setStampRotation(p.stampRotation);
          if (typeof p.officerSigSpace === "number") setOfficerSigSpace(p.officerSigSpace);
          if (typeof p.approvalSpace === "number") setApprovalSpace(p.approvalSpace);
        }
      }
    } catch {}
    // Mark as hydrated after loading so subsequent slider modifications are persisted
    const timer = setTimeout(() => {
      isStylesHydratedRef.current = true;
    }, 60);
    return () => clearTimeout(timer);
  }, []);

  // 2. Auto-save styles to localStorage whenever any style value changes (after hydration)
  useEffect(() => {
    if (!isStylesHydratedRef.current) return;
    try {
      if (typeof window !== "undefined") {
        localStorage.setItem(
          "dlb_doc_styles_v3",
          JSON.stringify({
            docFontSize,
            docFontFamily,
            docLineHeight,
            docPaddingX,
            docPaddingY,
            docSectionSpacing,
            sigScale,
            sigOffsetY,
            sigTopSpace,
            stampScale,
            stampRotation,
            officerSigSpace,
            approvalSpace,
          })
        );
        setStyleSavedNotice(true);
        const timer = setTimeout(() => setStyleSavedNotice(false), 1600);
        return () => clearTimeout(timer);
      }
    } catch {}
  }, [
    docFontSize,
    docFontFamily,
    docLineHeight,
    docPaddingX,
    docPaddingY,
    docSectionSpacing,
    sigScale,
    sigOffsetY,
    sigTopSpace,
    stampScale,
    stampRotation,
    officerSigSpace,
    approvalSpace,
  ]);

  const resetDocStyles = () => {
    setDocFontSize(11.5);
    setDocFontFamily("serif");
    setDocLineHeight(1.36);
    setDocPaddingX(34);
    setDocPaddingY(26);
    setDocSectionSpacing(8);
    setSigScale(135);
    setSigOffsetY(-42);
    setSigTopSpace(6);
    setStampScale(140);
    setStampRotation(-1);
    setOfficerSigSpace(14);
    setApprovalSpace(16);
    try {
      if (typeof window !== "undefined") {
        localStorage.setItem(
          "dlb_doc_styles_v3",
          JSON.stringify({
            docFontSize: 11.5,
            docFontFamily: "serif",
            docLineHeight: 1.36,
            docPaddingX: 34,
            docPaddingY: 26,
            docSectionSpacing: 8,
            sigScale: 135,
            sigOffsetY: -42,
            sigTopSpace: 6,
            stampScale: 140,
            stampRotation: -1,
            officerSigSpace: 14,
            approvalSpace: 16,
          })
        );
      }
    } catch {}
    setStyleSavedNotice(true);
    setTimeout(() => setStyleSavedNotice(false), 2000);
  };

  // Check if letter belongs to S. W. O. Silva (030409 / 03/409)
  const isSilva = useMemo(() => {
    const code = (letterAgentCode || "").replace(/\D/g, "");
    const name = (letterAgentName || "").toLowerCase();
    return (
      code.includes("030409") ||
      code.includes("30409") ||
      code.includes("03409") ||
      code === "03/409" ||
      name.includes("සිල්වා") ||
      name.includes("silva") ||
      name.includes("ඔස්මන්") ||
      name.includes("osman")
    );
  }, [letterAgentCode, letterAgentName]);
  const [lotteryBookQtys, setLotteryBookQtys] = useState<Record<string, string>>({
    "අද කෝටිපති": "",
    "කප්රුක": "",
    "ලග්න": "",
    "සසිරි": "",
    "ශනිදා": "",
    "සුපර් බෝල්": "",
    "සුපිරි ධන සම්පත": "",
    "ජය සම්පත": "",
    "වාසි": "",
  });

  // State for fetched returns by lottery
  const [lotteryReturnsByAgent, setLotteryReturnsByAgent] = useState<Record<string, Record<string, number>>>({});
  const [dateLotteryTotals, setDateLotteryTotals] = useState<Record<string, number>>({});
  const [isFetchingDateReturns, setIsFetchingDateReturns] = useState<boolean>(false);
  const [returnsLoadedDate, setReturnsLoadedDate] = useState<string | null>(null);
  const [letterViewTarget, setLetterViewTarget] = useState<"agent" | "office">("agent");
  const [quantityUnit, setQuantityUnit] = useState<"tickets" | "books">("tickets");

  // 2 Previews State: 1. Notice Letter (District Distributor Total) | 2. Agent Return Proof Annexure
  const [activePreviewTab, setActivePreviewTab] = useState<"notice" | "proof">("notice");
  const [proofSelectedAgents, setProofSelectedAgents] = useState<Set<string>>(new Set());
  const [printBundle, setPrintBundle] = useState<boolean>(false);
  const [annexureTitle, setAnnexureTitle] = useState<string>(
    "අනුමත 5% සීමාව ඉක්මවා ආපසු එවුම් සිදුකළ අලෙවි නියෝජිතයන්ගේ සාක්ෂි ලේඛනය"
  );

  // Email Subject and Body for Officer & DLB MOU Submission (To: rumeshdlb@gmail.com, CC: mou@dlb.lk)
  const emailSubject = useMemo(() => {
    return `අනුමත ප්‍රතිශතය ඉක්මවා සිදුකරන ආපසු එවුම් (Return) - ${letterDistrict} - ${letterAgentName} (${letterAgentCode}) - ${selectedDate}`;
  }, [letterDistrict, letterAgentName, letterAgentCode, selectedDate]);

  const emailBody = useMemo(() => {
    return `ගරු නිලධාරීතුමනි (${letterOfficerName}),

${selectedDate} දිනට අදාළව අනුමත ප්‍රතිශතය ඉක්මවා සිදුකරන ලද ආපසු එවුම් (Return) පිළිබඳ නිල ලිපිය සහ සාක්ෂි ලේඛනය (Proof Annexure) මේ සමඟ PDF ගොනු ලෙස අමුණා ඇත.

• බෙදාහැරීමේ අලෙවි නියෝජිත: ${letterAgentName} (${letterAgentCode})
• දිස්ත්‍රික්කය: ${letterDistrict}
• අදාළ දිනය: ${selectedDate}
${letterReason ? `• ඉදිරිපත් කරන හේතුව: ${letterReason}\n` : ""}
කරුණාකර අමුණා ඇති PDF ලේඛන සලකා බලා අවශ්‍ය නිර්දේශය ලබාදෙන මෙන් කාරුණිකව ඉල්ලා සිටිමි.

ස්තූතියි,
${letterAgentName}
${letterAgentCode}`;
  }, [
    letterOfficerName,
    selectedDate,
    letterDistrict,
    letterAgentName,
    letterAgentCode,
    letterReason,
  ]);

  const handleSendMailto = () => {
    const to = encodeURIComponent(emailTo.trim() || "rumeshdlb@gmail.com");
    const cc = encodeURIComponent(emailCc.trim() || "mou@dlb.lk");
    const subject = encodeURIComponent(emailSubject);
    const body = encodeURIComponent(emailBody);
    window.location.href = `mailto:${to}?cc=${cc}&subject=${subject}&body=${body}`;
  };

  const handleOpenGmailWeb = () => {
    const to = encodeURIComponent(emailTo.trim() || "rumeshdlb@gmail.com");
    const cc = encodeURIComponent(emailCc.trim() || "mou@dlb.lk");
    const subject = encodeURIComponent(emailSubject);
    const body = encodeURIComponent(emailBody);
    const url = `https://mail.google.com/mail/?view=cm&fs=1&to=${to}&cc=${cc}&su=${subject}&body=${body}`;
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const handleCopyEmailContent = async () => {
    try {
      const fullText = `To: ${emailTo.trim() || "rumeshdlb@gmail.com"}\nCC: ${emailCc.trim() || "mou@dlb.lk"}\nSubject: ${emailSubject}\n\n${emailBody}`;
      await navigator.clipboard.writeText(fullText);
      setCopyEmailSuccess(true);
      setTimeout(() => setCopyEmailSuccess(false), 2200);
    } catch {}
  };

  const previewSheetRef = useRef<HTMLDivElement>(null);
  const proofSheetRef = useRef<HTMLDivElement>(null);

  const activeDateRange = useMemo(() => {
    if (!selectedDate) return { start: "", end: "" };
    if (reportMode === "daily") {
      return { start: selectedDate, end: selectedDate };
    } else if (reportMode === "weekly") {
      return getWeekRange(selectedDate);
    } else {
      return getMonthRange(selectedDate);
    }
  }, [selectedDate, reportMode]);

  const sinhalaDate = useMemo(() => getSinhalaDateParts(selectedDate), [selectedDate]);

  const waivedLotteriesList = useMemo(() => thresholdConfig?.waivedLotteries || [], [thresholdConfig]);

  const allAgentResults = useMemo(() => {
    if (parsedSalesDatasets.length === 0) return [];

    const activeSales = parsedSalesDatasets.filter(
      (f) => !(excludeWaivedLotteries && f.lottery && isLotteryWaived(f.lottery, thresholdConfig))
    );
    const activeReturns = parsedReturnDatasets.filter(
      (f) => !(excludeWaivedLotteries && f.lottery && isLotteryWaived(f.lottery, thresholdConfig))
    );

    const salesSum = new Map<string, number>();
    const nameVolMap = new Map<string, Map<string, number>>();
    const fallbackNameMap = new Map<string, string>();
    const rangesByLottery = new Map<string, { code: string; fromN: number; toN: number }[]>();

    for (const sf of activeSales) {
      for (const row of sf.rows) {
        salesSum.set(row.agentCode, (salesSum.get(row.agentCode) ?? 0) + row.qty);
        if (row.agentName) {
          let volByName = nameVolMap.get(row.agentCode);
          if (!volByName) {
            volByName = new Map<string, number>();
            nameVolMap.set(row.agentCode, volByName);
          }
          volByName.set(row.agentName, (volByName.get(row.agentName) ?? 0) + row.qty);
        }
        if (sf.lottery && typeof row.fromN === "number" && typeof row.toN === "number") {
          const list = rangesByLottery.get(sf.lottery) || [];
          list.push({ code: row.agentCode, fromN: row.fromN, toN: row.toN });
          rangesByLottery.set(sf.lottery, list);
        }
      }
    }

    const nameMap = new Map<string, string>();
    for (const [code, volByName] of nameVolMap.entries()) {
      let bestName = "";
      let bestVol = -1;
      for (const [nm, vol] of volByName.entries()) {
        if (vol > bestVol) {
          bestVol = vol;
          bestName = nm;
        }
      }
      if (bestName) nameMap.set(code, bestName);
    }

    const returnSum = new Map<string, number>();
    let unassignedTotalQty = 0;

    for (const rf of activeReturns) {
      for (const row of rf.agentReturns) {
        returnSum.set(row.agentCode, (returnSum.get(row.agentCode) ?? 0) + row.qty);
        if (row.agentName && !nameMap.has(row.agentCode) && !fallbackNameMap.has(row.agentCode)) {
          fallbackNameMap.set(row.agentCode, row.agentName);
        }
      }
      const lotRanges = rf.lottery ? rangesByLottery.get(rf.lottery) || [] : [];
      for (const u of rf.unassignedReturns) {
        let matchedAgent: string | null = null;
        if (u.fromN > 0 && u.toN > 0 && lotRanges.length > 0) {
          const hit = lotRanges.find((r) => u.fromN >= r.fromN && u.toN <= r.toN);
          if (hit) matchedAgent = hit.code;
        }
        if (matchedAgent) {
          returnSum.set(matchedAgent, (returnSum.get(matchedAgent) ?? 0) + u.qty);
        } else {
          unassignedTotalQty += u.qty;
        }
      }
    }

    const allCodes = new Set([...salesSum.keys(), ...returnSum.keys()]);
    const merged: AgentResultRow[] = [];
    for (const agentCode of allCodes) {
      const salesQty = salesSum.get(agentCode) ?? 0;
      const returnQty = returnSum.get(agentCode) ?? 0;
      if (salesQty <= 0 && returnQty <= 0) continue;
      const returnPct = salesQty > 0 ? (returnQty / salesQty) * 100 : 0;
      merged.push({
        rank: 0,
        agentCode,
        agentName: nameMap.get(agentCode) || fallbackNameMap.get(agentCode),
        salesQty,
        returnQty,
        actualSales: salesQty - returnQty,
        returnPct,
      });
    }

    merged.sort((a, b) => b.returnPct - a.returnPct);

    if (unassignedTotalQty > 0) {
      merged.push({
        rank: 0,
        agentCode: "UNASSIGNED",
        agentName: "Unassigned / Direct Distributor Stock",
        salesQty: 0,
        returnQty: unassignedTotalQty,
        actualSales: -unassignedTotalQty,
        returnPct: 0,
        isUnassigned: true,
      });
    }

    return merged;
  }, [parsedSalesDatasets, parsedReturnDatasets, thresholdConfig, excludeWaivedLotteries]);

  const clearParsedResults = () => {
    setParsedSalesDatasets([]);
    setParsedReturnDatasets([]);
  };

  const filteredResults = useMemo(() => {
    let list = allAgentResults.filter((r) => !excludedAgents.has(r.agentCode));
    if (showOnlyExceeded) {
      list = list.filter((r) => !r.isUnassigned && r.returnPct >= returnThreshold);
    }
    const regular = list.filter((r) => !r.isUnassigned).sort((a, b) => b.returnPct - a.returnPct);
    const unassigned = list.filter((r) => r.isUnassigned);
    return [
      ...regular.map((r, idx) => ({ ...r, rank: idx + 1 })),
      ...unassigned.map((r) => ({ ...r, rank: 0 })),
    ];
  }, [allAgentResults, excludedAgents, showOnlyExceeded, returnThreshold]);

  const overallTotals = useMemo(() => {
    let totalSalesQty = 0;
    let totalReturnQty = 0;
    let unassignedReturnQty = 0;
    let uniqueAgents = 0;
    for (const r of filteredResults) {
      if (r.isUnassigned) {
        unassignedReturnQty += r.returnQty;
      } else {
        uniqueAgents += 1;
      }
      totalSalesQty += r.salesQty;
      totalReturnQty += r.returnQty;
    }
    const overallReturnPct = totalSalesQty > 0 ? (totalReturnQty / totalSalesQty) * 100 : 0;
    return {
      uniqueAgents,
      totalSalesQty,
      totalReturnQty,
      unassignedReturnQty,
      overallReturnPct,
    };
  }, [filteredResults]);

  // Proof Annexure: compute list of checked agents and their totals
  const proofListRows = useMemo(() => {
    return allAgentResults
      .filter((r) => proofSelectedAgents.has(r.agentCode))
      .sort((a, b) => b.returnPct - a.returnPct)
      .map((r, idx) => ({
        ...r,
        rank: idx + 1,
      }));
  }, [allAgentResults, proofSelectedAgents]);

  const proofTotals = useMemo(() => {
    let sales = 0;
    let returns = 0;
    for (const r of proofListRows) {
      sales += r.salesQty;
      returns += r.returnQty;
    }
    const pct = sales > 0 ? (returns / sales) * 100 : 0;
    return {
      count: proofListRows.length,
      sales,
      returns,
      returnPct: pct,
    };
  }, [proofListRows]);

  // Auto-initialize Proof selection with all sub-agents exceeding return threshold (> 5%)
  useEffect(() => {
    if (allAgentResults.length > 0) {
      const highReturns = new Set(
        allAgentResults
          .filter((r) => !r.isUnassigned && r.returnPct >= returnThreshold)
          .map((r) => r.agentCode)
      );
      setProofSelectedAgents(highReturns);
      const firstRegular = allAgentResults.find((r) => !r.isUnassigned) || allAgentResults[0];
      setSelectedAgent(firstRegular);
    } else {
      setProofSelectedAgents(new Set());
    }
  }, [allAgentResults, returnThreshold]);

  // Helper to sync letter table cells from totalsMap (strictly in returned books)
  function syncLetterQtys(totalsMap: Record<string, number>) {
    const newQtys: Record<string, string> = {};
    for (const lot of OFFICIAL_SINHALA_LOTTERIES) {
      const rawVal = totalsMap[lot];
      if (typeof rawVal === "number" && rawVal > 0) {
        newQtys[lot] = rawVal.toString();
      } else {
        newQtys[lot] = "";
      }
    }
    setLotteryBookQtys(newQtys);
  }

  // Selecting an agent row toggles proof inclusion and highlights the row, WITHOUT mutating the District Notice!
  function handleSelectAgent(agent: AgentResultRow) {
    setSelectedAgent(agent);
    handleToggleProofAgent(agent.agentCode);
  }

  function handleToggleProofAgent(agentCode: string) {
    setProofSelectedAgents((prev) => {
      const next = new Set(prev);
      if (next.has(agentCode)) {
        next.delete(agentCode);
      } else {
        next.add(agentCode);
      }
      return next;
    });
  }

  function handleSelectAllProofAgents() {
    setProofSelectedAgents(
      new Set(filteredResults.filter((r) => !r.isUnassigned).map((r) => r.agentCode))
    );
  }

  function handleSelectExceededProofAgents() {
    setProofSelectedAgents(
      new Set(
        allAgentResults
          .filter((r) => !r.isUnassigned && r.returnPct >= returnThreshold)
          .map((r) => r.agentCode)
      )
    );
  }

  function handleClearProofAgents() {
    setProofSelectedAgents(new Set());
  }

  function handleSelectOfficeTotal() {
    // legacy stub
  }

  function handleToggleUnit(_unit: "tickets" | "books") {
    // legacy stub
  }

  // Filter saved files so we only include days that have both ERP and Return uploads
  const { activeErpFiles, activeReturnFiles, activeDates } = useMemo(() => {
    if (reportMode === "daily") {
      return {
        activeErpFiles: dbErpFiles,
        activeReturnFiles: dbReturnFiles,
        activeDates: new Set(selectedDate ? [selectedDate] : []),
      };
    }
    const erpDates = new Set(dbErpFiles.map((f) => f.uploadDate));
    const returnDates = new Set(dbReturnFiles.map((f) => f.uploadDate));
    const intersection = new Set([...erpDates].filter((d) => returnDates.has(d)));
    return {
      activeErpFiles: dbErpFiles.filter((f) => intersection.has(f.uploadDate)),
      activeReturnFiles: dbReturnFiles.filter((f) => intersection.has(f.uploadDate)),
      activeDates: intersection,
    };
  }, [dbErpFiles, dbReturnFiles, reportMode, selectedDate]);

  async function processReturnFilesDetailed(
    files: File[],
    records?: ReturnUploadedFileRecord[]
  ): Promise<{
    nextAgentMap: Record<string, Record<string, number>>;
    nextTotals: Record<string, number>;
    parsedFiles: ParsedReturnFile[];
  }> {
    const nextAgentMap: Record<string, Record<string, number>> = {};
    const nextTotals: Record<string, number> = {};
    const parsedFiles: ParsedReturnFile[] = [];
    let matchedDistributorCode: string | null = null;
    let matchedDistributorName: string | null = null;
    let matchedDistrict: string | null = null;
    let matchedReason: string | null = null;

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const rec = records?.[i];
      const d = await readSheet2D(f);
      const parsed = parseReturnSheetDetailed(d, {
        fileName: f.name,
        gameId: rec?.gameId || (f as any).gameId,
        gameName: rec?.gameName || (f as any).gameName,
      });

      const lot =
        parsed.lottery ||
        toOfficialSinhalaLotteryName(
          rec?.gameId || rec?.gameName || rec?.fileName || f.name || ""
        );

      const fileReturnQty =
        typeof rec?.returnQty === "number" && rec.returnQty > 0
          ? rec.returnQty
          : parsed.totalQty > 0
          ? parsed.totalQty
          : extractFileReturnQuantity(d);

      parsedFiles.push({
        lottery: lot,
        fileName: f.name,
        totalQty: fileReturnQty,
        agentReturns: parsed.agentReturns,
        unassignedReturns: parsed.unassignedReturns || [],
      });

      if (lot && OFFICIAL_SINHALA_LOTTERIES.includes(lot)) {
        // Add to date totals
        nextTotals[lot] = (nextTotals[lot] || 0) + fileReturnQty;

        // If file had a distributor code in the header
        if (parsed.distributorCode) {
          matchedDistributorCode = parsed.distributorCode;
          if (!nextAgentMap[parsed.distributorCode]) {
            nextAgentMap[parsed.distributorCode] = {};
          }
          nextAgentMap[parsed.distributorCode][lot] =
            (nextAgentMap[parsed.distributorCode][lot] || 0) + fileReturnQty;
        }

        if (parsed.distributorName) matchedDistributorName = parsed.distributorName;
        if (parsed.district) matchedDistrict = parsed.district;
        if (parsed.reason) matchedReason = parsed.reason;

        // Add subagent rows
        for (const row of parsed.agentReturns) {
          if (!nextAgentMap[row.agentCode]) {
            nextAgentMap[row.agentCode] = {};
          }
          nextAgentMap[row.agentCode][lot] =
            (nextAgentMap[row.agentCode][lot] || 0) + row.qty;
        }
      }
    }

    setLotteryReturnsByAgent(nextAgentMap);
    setDateLotteryTotals(nextTotals);

    if (matchedDistributorName) {
      setLetterAgentName(toSinhalaAgentName(matchedDistributorName, matchedDistributorCode || undefined));
    }
    if (matchedDistributorCode) {
      setLetterAgentCode(matchedDistributorCode);
    }
    if (matchedDistrict) {
      setLetterDistrict(toSinhalaDistrict(matchedDistrict));
    }
    if (matchedReason) {
      setLetterReason(toSinhalaReason(matchedReason));
    }

    syncLetterQtys(nextTotals);

    return { nextAgentMap, nextTotals, parsedFiles };
  }

  async function fetchAndProcessReturnsForDate(
    targetDate: string,
    filesToFetch: ReturnUploadedFileRecord[]
  ) {
    if (!targetDate || filesToFetch.length === 0) return;
    setIsFetchingDateReturns(true);
    try {
      // 1. Immediately populate from any known returnQty in filesToFetch (0ms)
      const immediateTotals: Record<string, number> = {};
      for (const u of filesToFetch) {
        const lot = toOfficialSinhalaLotteryName(u.gameId || u.gameName || u.fileName);
        if (lot && typeof u.returnQty === "number" && u.returnQty > 0) {
          immediateTotals[lot] = (immediateTotals[lot] || 0) + u.returnQty;
        }
      }
      if (Object.keys(immediateTotals).length > 0) {
        setDateLotteryTotals((prev) => ({ ...prev, ...immediateTotals }));
        syncLetterQtys(immediateTotals);
      }

      // 2. Fetch and parse detailed sheets in background
      const fetched: File[] = [];
      for (const u of filesToFetch) {
        if (!u.downloadUrl) continue;
        try {
          const proxyUrl = `/api/proxy?url=${encodeURIComponent(u.downloadUrl)}`;
          const res = await fetch(proxyUrl);
          if (!res.ok) continue;
          const blob = await res.blob();
          const file = new File([blob], u.fileName, {
            type: blob.type || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          });
          (file as any).gameId = u.gameId;
          (file as any).gameName = u.gameName;
          fetched.push(file);
        } catch (e) {
          console.warn(`Could not fetch return file ${u.fileName}:`, e);
        }
      }
      if (fetched.length > 0) {
        setReturnFiles(fetched);
        await processReturnFilesDetailed(fetched, filesToFetch);
        setReturnsLoadedDate(targetDate);
      }
    } catch (err) {
      console.error("Error fetching actual returns for date:", err);
    } finally {
      setIsFetchingDateReturns(false);
    }
  }

  useEffect(() => {
    if (!activeDateRange.start || !activeDateRange.end) {
      setDbErpFiles([]);
      setDbReturnFiles([]);
      return;
    }
    let isMounted = true;
    setIsLoadingDbFiles(true);
    const erpPromise = reportMode === "daily" 
      ? listUploadedFilesByDate(selectedDate) 
      : listUploadedFilesByDateRange(activeDateRange.start, activeDateRange.end);
    const retPromise = reportMode === "daily"
      ? listReturnUploadedFilesByDate(selectedDate)
      : listReturnUploadedFilesByDateRange(activeDateRange.start, activeDateRange.end);

    Promise.all([erpPromise, retPromise])
      .then(([erpFiles, retFiles]) => {
        if (!isMounted) return;
        setDbErpFiles(erpFiles);
        setDbReturnFiles(retFiles);
        setIsLoadingDbFiles(false);

        // If today has no files yet, automatically try 2026-11-07 on initial daily view
        if (reportMode === "daily" && erpFiles.length === 0 && retFiles.length === 0 && selectedDate === todayKey()) {
          listReturnUploadedFilesByDate("2026-11-07").then((yFiles) => {
            if (isMounted && yFiles.length > 0) {
              setSelectedDate("2026-11-07");
            }
          });
          return;
        }

        // If no files found for the selected date, clear previous calculations
        if (erpFiles.length === 0 && retFiles.length === 0) {
          clearParsedResults();
          setExcludedAgents(new Set());
          setDateLotteryTotals({});
          setLotteryBookQtys({
            "අද කෝටිපති": "",
            "කප්රුක": "",
            "ලග්න": "",
            "සසිරි": "",
            "ශනිදා": "",
            "සුපර් බෝල්": "",
            "සුපිරි ධන සම්පත": "",
            "ජය සම්පත": "",
            "වාසි": "",
          });
          return;
        }

        // Execute full sales vs returns analysis when both are present, or fetch return blanks alone
        if (erpFiles && erpFiles.length > 0 && retFiles && retFiles.length > 0) {
          handleLoadSavedAndRun(erpFiles, retFiles);
        } else if (retFiles && retFiles.length > 0) {
          clearParsedResults();
          fetchAndProcessReturnsForDate(selectedDate, retFiles);
        } else {
          clearParsedResults();
        }
      })
      .catch((err) => {
        if (!isMounted) return;
        console.error("Error loading DB files:", err);
        setIsLoadingDbFiles(false);
      });

    return () => {
      isMounted = false;
    };
  }, [selectedDate, reportMode, activeDateRange]);

  async function runAnalysisForFiles(
    sFiles: File[],
    rFiles: File[],
    sRecords?: UploadedFileRecord[],
    rRecords?: ReturnUploadedFileRecord[],
    preParsedReturns?: ParsedReturnFile[]
  ) {
    setError(null);
    clearParsedResults();
    if (!selectedDate) return setError("Please select a date first.");
    if (sFiles.length === 0) return setError("Please upload at least one Sales file.");

    setIsBusy(true);
    try {
      const nextSalesDatasets: ParsedSalesFile[] = [];
      let totalSalesRowsCount = 0;

      for (let i = 0; i < sFiles.length; i++) {
        const f = sFiles[i];
        const rec = sRecords?.[i];
        const d = await readSheet2D(f);
        const rows = parseSales(d);
        totalSalesRowsCount += rows.length;
        const lot = detectLotteryFromMetadata({
          fileName: f.name,
          gameId: rec?.gameId || (f as any).gameId,
          gameName: rec?.gameName || (f as any).gameName,
          sheetData: d,
        });
        nextSalesDatasets.push({
          lottery: lot,
          fileName: f.name,
          rows,
        });
      }
      if (totalSalesRowsCount === 0) {
        throw new Error("No valid sales records parsed from the files.");
      }

      let nextReturnDatasets: ParsedReturnFile[] = [];
      if (preParsedReturns && preParsedReturns.length > 0) {
        nextReturnDatasets = preParsedReturns;
      } else if (rFiles.length > 0) {
        const detailedRes = await processReturnFilesDetailed(rFiles, rRecords);
        nextReturnDatasets = detailedRes.parsedFiles;
      }

      setParsedSalesDatasets(nextSalesDatasets);
      setParsedReturnDatasets(nextReturnDatasets);
      setExcludedAgents(new Set());
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to parse files.");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleLoadSavedAndRun(
    explicitErpFiles?: UploadedFileRecord[],
    explicitRetFiles?: ReturnUploadedFileRecord[]
  ) {
    setError(null);
    if (!selectedDate) return setError("Please select a date first.");

    const erpToUse = explicitErpFiles || activeErpFiles;
    const retToUse = explicitRetFiles || activeReturnFiles;

    if (erpToUse.length === 0 || retToUse.length === 0) {
      return;
    }

    setIsFetchingSaved(true);
    setIsBusy(true);

    try {
      // 1. Parallel download for ERP files
      const erpPromises = erpToUse
        .filter((u) => !!u.downloadUrl)
        .map(async (u) => {
          try {
            const proxyUrl = `/api/proxy?url=${encodeURIComponent(u.downloadUrl)}`;
            const res = await fetch(proxyUrl);
            if (!res.ok) return null;
            const blob = await res.blob();
            const file = new File([blob], u.fileName, {
              type: blob.type || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            });
            (file as any).gameId = u.gameId;
            (file as any).gameName = u.gameName;
            return { file, rec: u };
          } catch (e) {
            console.warn(`Could not load ERP file ${u.fileName}:`, e);
            return null;
          }
        });

      // 2. Parallel download for Return files
      const retPromises = retToUse
        .filter((u) => !!u.downloadUrl)
        .map(async (u) => {
          try {
            const proxyUrl = `/api/proxy?url=${encodeURIComponent(u.downloadUrl)}`;
            const res = await fetch(proxyUrl);
            if (!res.ok) return null;
            const blob = await res.blob();
            const file = new File([blob], u.fileName, {
              type: blob.type || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            });
            (file as any).gameId = u.gameId;
            (file as any).gameName = u.gameName;
            return { file, rec: u };
          } catch (e) {
            console.warn(`Could not load Return file ${u.fileName}:`, e);
            return null;
          }
        });

      const [fetchedErpResults, fetchedRetResults] = await Promise.all([
        Promise.all(erpPromises),
        Promise.all(retPromises),
      ]);

      const validErp = fetchedErpResults.filter((x): x is { file: File; rec: UploadedFileRecord } => x !== null);
      const validRet = fetchedRetResults.filter((x): x is { file: File; rec: ReturnUploadedFileRecord } => x !== null);
      const fetchedSales = validErp.map((x) => x.file);
      const fetchedReturns = validRet.map((x) => x.file);
      const fetchedErpRecords = validErp.map((x) => x.rec);
      const fetchedRetRecords = validRet.map((x) => x.rec);

      if (fetchedSales.length === 0) {
        throw new Error("Unable to download ERP sales files from storage.");
      }

      setSalesFiles(fetchedSales);
      setReturnFiles(fetchedReturns);

      let preParsedReturns: ParsedReturnFile[] = [];
      if (fetchedReturns.length > 0) {
        const detailed = await processReturnFilesDetailed(fetchedReturns, fetchedRetRecords);
        preParsedReturns = detailed.parsedFiles;
        setReturnsLoadedDate(selectedDate);
      }
      await runAnalysisForFiles(
        fetchedSales,
        fetchedReturns,
        fetchedErpRecords,
        fetchedRetRecords,
        preParsedReturns
      );
    } catch (err: any) {
      console.error("Auto analysis failed:", err);
      setError(err?.message || "Error running sales vs returns analysis.");
    } finally {
      setIsFetchingSaved(false);
      setIsBusy(false);
    }
  }

  function getPdfBaseName(kind: "notice" | "proof" | "bundle"): string {
    const safeDate = selectedDate || todayKey();
    const safeCode = (letterAgentCode || "030409").replace(/[^a-zA-Z0-9_-]/g, "");
    if (kind === "notice") return `Notice_${safeDate}_${safeCode}`;
    if (kind === "proof") return `Proof_${safeDate}_${safeCode}`;
    return `Notice_Proof_${safeDate}_${safeCode}`;
  }

  function printWithTitle(title: string, cleanup?: () => void) {
    const prevTitle = document.title;
    document.title = title;
    const restore = () => {
      document.title = prevTitle;
      window.removeEventListener("afterprint", restore);
      cleanup?.();
    };
    window.addEventListener("afterprint", restore);
    setTimeout(() => {
      window.print();
      setTimeout(restore, 1000);
    }, 60);
  }

  function handlePrintActive() {
    setPrintBundle(false);
    printWithTitle(getPdfBaseName(activePreviewTab === "notice" ? "notice" : "proof"));
  }

  function handlePrintBoth() {
    setPrintBundle(true);
    printWithTitle(getPdfBaseName("bundle"), () => setPrintBundle(false));
  }

  async function renderElementToCanvas(el: HTMLElement) {
    const html2canvas = (await import("html2canvas")).default;
    const probeCanvas = document.createElement("canvas");
    const probeCtx = probeCanvas.getContext("2d");
    const toRgb = (cssColor: string, fallback = "#0f172a"): string => {
      if (!probeCtx || !cssColor) return fallback;
      try {
        probeCtx.fillStyle = fallback;
        probeCtx.fillStyle = cssColor;
        const out = probeCtx.fillStyle;
        if (typeof out === "string" && (out.startsWith("#") || out.startsWith("rgb"))) {
          return out;
        }
      } catch {}
      return fallback;
    };

    const sanitizeUnsupportedCssColors = (rawCss: string): string =>
      rawCss.replace(
        /(?:oklch|oklab|lab|lch|color-mix)\((?:[^()]|\([^()]*\))*\)/gi,
        (match) => toRgb(match, "#334155")
      );

    return html2canvas(el, {
      scale: 2.5,
      useCORS: true,
      backgroundColor: "#ffffff",
      onclone: (clonedDoc, clonedEl) => {
        clonedEl.classList.remove("hidden");
        clonedEl.style.display = "block";

        // 1. Replace modern CSS color functions inside cloned <style> tags so html2canvas never throws on Tailwind v4 oklch/lab rules
        clonedDoc.querySelectorAll("style").forEach((styleNode) => {
          if (styleNode.textContent && /(oklch|oklab|lab|lch|color-mix)\(/i.test(styleNode.textContent)) {
            styleNode.textContent = sanitizeUnsupportedCssColors(styleNode.textContent);
          }
        });

        // 2. Replace editable <input> elements inside the cloned sheet with centered text spans for crisp PDF rendering
        clonedEl.querySelectorAll("input").forEach((inp) => {
          const span = clonedDoc.createElement("div");
          span.textContent = inp.value || inp.placeholder || "";
          span.className = inp.className;
          span.style.textAlign = "center";
          span.style.color = "#000000";
          span.style.backgroundColor = "transparent";
          inp.parentNode?.replaceChild(span, inp);
        });

        // 3. Inline safe RGB colors & strip heavy Tailwind v4 box-shadows on the cloned subtree
        const win = clonedDoc.defaultView || window;
        const allNodes = [clonedEl, ...Array.from(clonedEl.querySelectorAll<HTMLElement>("*"))];
        const colorProps: Array<[keyof CSSStyleDeclaration, string]> = [
          ["color", "#000000"],
          ["backgroundColor", "transparent"],
          ["borderTopColor", "#1e293b"],
          ["borderRightColor", "#1e293b"],
          ["borderBottomColor", "#1e293b"],
          ["borderLeftColor", "#1e293b"],
          ["outlineColor", "transparent"],
        ];
        for (const node of allNodes) {
          const cs = win.getComputedStyle(node);
          node.style.boxShadow = "none";
          for (const [prop, fallback] of colorProps) {
            const val = cs[prop];
            if (typeof val === "string" && /(oklch|oklab|lab|lch|color-mix)/i.test(val)) {
              (node.style as any)[prop] = toRgb(val, fallback);
            }
          }
        }
        clonedEl.style.backgroundColor = "#ffffff";
        clonedEl.style.boxShadow = "none";
        clonedEl.style.border = "none";
        clonedEl.style.outline = "none";
      },
    });
  }

  async function handleDownloadActivePdf() {
    const el = activePreviewTab === "notice" ? previewSheetRef.current : proofSheetRef.current;
    if (!el) return;
    const kind = activePreviewTab === "notice" ? "notice" : "proof";
    try {
      setIsDownloadingLetter(true);
      const canvas = await renderElementToCanvas(el);
      const imgData = canvas.toDataURL("image/png");
      const pdf = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: "a4",
      });
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfPageHeight = pdf.internal.pageSize.getHeight();
      const pdfHeight = (canvas.height * pdfWidth) / canvas.width;
      let finalW = pdfWidth;
      let finalH = pdfHeight;
      let posX = 0;
      const posY = 0;
      if (finalH > pdfPageHeight) {
        const ratio = pdfPageHeight / finalH;
        finalH = pdfPageHeight;
        finalW = pdfWidth * ratio;
        posX = (pdfWidth - finalW) / 2;
      }
      pdf.addImage(imgData, "PNG", posX, posY, finalW, finalH);
      pdf.save(`${getPdfBaseName(kind)}.pdf`);
    } catch (err) {
      console.error("PDF generation failed, launching print fallback:", err);
      printWithTitle(getPdfBaseName(kind));
    } finally {
      setIsDownloadingLetter(false);
    }
  }

  async function handleDownloadBundlePdf() {
    const elNotice = previewSheetRef.current;
    const elProof = proofSheetRef.current;
    if (!elNotice || !elProof) return handleDownloadActivePdf();
    try {
      setIsDownloadingLetter(true);
      const canvasNotice = await renderElementToCanvas(elNotice);
      const canvasProof = await renderElementToCanvas(elProof);

      const pdf = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: "a4",
      });

      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfPageHeight = pdf.internal.pageSize.getHeight();

      // Page 1: Notice Letter
      const noticeHeight = (canvasNotice.height * pdfWidth) / canvasNotice.width;
      let noticeW = pdfWidth;
      let noticeH = noticeHeight;
      let noticeX = 0;
      if (noticeH > pdfPageHeight) {
        const ratio = pdfPageHeight / noticeH;
        noticeH = pdfPageHeight;
        noticeW = pdfWidth * ratio;
        noticeX = (pdfWidth - noticeW) / 2;
      }
      pdf.addImage(canvasNotice.toDataURL("image/png"), "PNG", noticeX, 0, noticeW, noticeH);

      // Page 2: Proof Annexure
      pdf.addPage();
      const proofHeight = (canvasProof.height * pdfWidth) / canvasProof.width;
      let proofW = pdfWidth;
      let proofH = proofHeight;
      let proofX = 0;
      if (proofH > pdfPageHeight) {
        const ratio = pdfPageHeight / proofH;
        proofH = pdfPageHeight;
        proofW = pdfWidth * ratio;
        proofX = (pdfWidth - proofW) / 2;
      }
      pdf.addImage(canvasProof.toDataURL("image/png"), "PNG", proofX, 0, proofW, proofH);

      pdf.save(`${getPdfBaseName("bundle")}.pdf`);
    } catch (err) {
      console.error("Bundle PDF generation failed:", err);
      handlePrintBoth();
    } finally {
      setIsDownloadingLetter(false);
    }
  }

  function handleDownloadSummary() {
    if (!filteredResults.length) return;
    const dateRangeStr =
      reportMode === "daily"
        ? selectedDate
        : `${activeDateRange.start} to ${activeDateRange.end}`;
    const meta = {
      date: selectedDate,
      mode: reportMode,
      dateRange: dateRangeStr,
    };
    if (downloadFormat === "excel") {
      downloadAllAsExcel(
        `agent_return_analysis_${selectedDate || "date"}.xlsx`,
        meta,
        filteredResults,
        overallTotals
      );
    } else {
      downloadAllAsPdf(
        `agent_return_analysis_${selectedDate || "date"}.pdf`,
        meta,
        filteredResults,
        overallTotals
      );
    }
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 pb-16 font-sans print-clean-container">
      {/* Print Styles: isolates preview documents with perfect margins and supports multi-page bundle printing */}
      <style jsx global>{`
        .dynamic-doc-spacing > :not([hidden]) ~ :not([hidden]) {
          margin-top: var(--doc-section-gap, 8px) !important;
        }

        @media print {
          @page {
            size: A4 portrait;
            margin: 0;
          }

          html, body {
            margin: 0 !important;
            padding: 0 !important;
            width: 100% !important;
            min-width: 100% !important;
            height: auto !important;
            background: #ffffff !important;
            color: #000000 !important;
            font-size: 10pt !important;
            overflow: visible !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }

          /* Hide all non-printable UI entirely from layout flow */
          .no-print,
          .no-print * {
            display: none !important;
          }

          /* Reset all parent containers so the preview documents span full page width naturally without offsets */
          .print-clean-container {
            display: block !important;
            width: 100% !important;
            max-width: 100% !important;
            min-width: 100% !important;
            height: auto !important;
            min-height: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            border: none !important;
            box-shadow: none !important;
            background: transparent !important;
            position: static !important;
            overflow: visible !important;
          }

          /* 1-Page Guarantee & Safe Margins for Notice Letter & Proof Annexure */
          #letter-preview-document,
          #agent-proof-attachment,
          .printable-preview-doc {
            display: block !important;
            width: 100% !important;
            max-width: 100% !important;
            min-height: auto !important;
            height: auto !important;
            box-sizing: border-box !important;
            padding: var(--print-padding, 18mm 20mm 16mm 20mm) !important;
            margin: 0 auto !important;
            border: none !important;
            box-shadow: none !important;
            background: #ffffff !important;
            color: #000000 !important;
            font-size: var(--doc-font-size, 10.5pt) !important;
            line-height: var(--doc-line-height, 1.34) !important;
            font-family: var(--doc-font-family, serif) !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
            overflow: visible !important;
          }

          /* Tighten spacing in print so all 8 sections easily fit in single sheet */
          .dynamic-doc-spacing > :not([hidden]) ~ :not([hidden]) {
            margin-top: 5px !important;
          }

          /* Multi-page break: page-break between multiple documents only */
          .printable-preview-doc:not(:last-child) {
            page-break-after: always !important;
            break-after: page !important;
          }

          /* Input fields in table print cleanly as centered text */
          .printable-preview-doc input {
            border: none !important;
            background: transparent !important;
            box-shadow: none !important;
            outline: none !important;
            color: #000000 !important;
            -webkit-text-fill-color: #000000 !important;
            text-align: center !important;
            font-weight: 800 !important;
            font-size: 11.5pt !important;
          }

          /* Tables and rows */
          .printable-preview-doc table {
            width: 100% !important;
            border-collapse: collapse !important;
          }

          .printable-preview-doc tr {
            page-break-inside: avoid !important;
          }

          .printable-preview-doc th,
          .printable-preview-doc td {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
            padding-top: 2.5px !important;
            padding-bottom: 2.5px !important;
          }
        }
      `}</style>

      {/* Top Navbar */}
      <div className="w-full bg-white border-b border-slate-200 px-4 sm:px-8 py-3.5 shadow-2xs no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="p-2.5 rounded-2xl bg-purple-50 text-purple-700 border border-purple-200">
              <FileText className="w-5 h-5" />
            </span>
            <div>
              <h1 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
                Return Analysis & Official Notice Preview
              </h1>
              <p className="text-xs text-slate-500 font-medium">
                Live A4 document preview of return notifications & agent analysis
              </p>
            </div>
          </div>

          {/* Quick Page Links & Panel Toggle */}
          <div className="flex items-center gap-2 flex-wrap text-xs">
            <button
              type="button"
              onClick={() => setShowRightPanel((prev) => !prev)}
              className={`px-3 py-1.5 rounded-xl font-bold transition shadow-xs flex items-center gap-1.5 ${
                showRightPanel
                  ? "bg-purple-100 text-purple-900 border border-purple-300 hover:bg-purple-200"
                  : "bg-purple-700 hover:bg-purple-800 text-white"
              }`}
              title={showRightPanel ? "Collapse Controls & Agent Breakdown" : "Expand Controls & Agent Breakdown"}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{showRightPanel ? "Hide Controls Panel" : "Controls & Breakdown"}</span>
              {showRightPanel ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            <Link
              href="/returns"
              className="px-3 py-1.5 rounded-xl bg-purple-700 hover:bg-purple-800 text-white font-bold transition shadow-xs"
            >
              Returns Page
            </Link>
            <Link
              href="/scan-balancing"
              className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold transition shadow-xs"
            >
              Scan Balancing
            </Link>
            <Link
              href="/daily-balance"
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition shadow-xs"
            >
              Daily Balance
            </Link>
            <Link
              href="/"
              className="px-3 py-1.5 rounded-xl bg-slate-700 hover:bg-slate-800 text-white font-bold transition shadow-xs"
            >
              Sales Page
            </Link>
          </div>
        </div>
      </div>

      {/* Main Layout Container: Single Centered Column (when hidden) or Two-Pane Grid (when expanded) */}
      <div className="w-full px-4 sm:px-6 lg:px-8 py-6 print-clean-container">
        <div
          className={`gap-6 items-start print-clean-container transition-all ${
            showRightPanel
              ? "grid grid-cols-1 lg:grid-cols-12"
              : "flex flex-col items-center max-w-4xl mx-auto"
          }`}
        >
          {/* =========================================================
              LEFT SIDE: A4 DOCUMENT PREVIEWS (1. NOTICE LETTER & 2. AGENT PROOF ANNEXURE)
              ========================================================= */}
          <div
            className={`space-y-3.5 print-clean-container ${
              showRightPanel
                ? rightPanelTab === "data"
                  ? "lg:col-span-5 xl:col-span-5 lg:sticky lg:top-4 w-full"
                  : "lg:col-span-6 xl:col-span-6 lg:sticky lg:top-4 w-full"
                : "w-full max-w-[620px]"
            }`}
          >
            {/* 2 Previews Switcher Tabs & Right Panel Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2 no-print">
              <div className="flex-1 flex items-center gap-1.5 p-1 rounded-2xl bg-white border border-slate-200 shadow-2xs">
                <button
                  type="button"
                  onClick={() => setActivePreviewTab("notice")}
                  className={`flex-1 py-2 px-3 rounded-xl text-xs font-black transition flex items-center justify-center gap-2 ${
                    activePreviewTab === "notice"
                      ? "bg-purple-700 text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                  }`}
                >
                  <FileText className="w-4 h-4" />
                  <span>1. Notice Letter</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActivePreviewTab("proof")}
                  className={`flex-1 py-2 px-3 rounded-xl text-xs font-black transition flex items-center justify-center gap-2 ${
                    activePreviewTab === "proof"
                      ? "bg-rose-700 text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                  }`}
                >
                  <CheckSquare className="w-4 h-4" />
                  <span>2. Proof Annexure</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                      activePreviewTab === "proof"
                        ? "bg-white text-rose-800"
                        : "bg-rose-100 text-rose-800"
                    }`}
                  >
                    {proofSelectedAgents.size}
                  </span>
                </button>
              </div>

              {/* Expand / Collapse Right Panel Toggle */}
              <button
                type="button"
                onClick={() => setShowRightPanel((prev) => !prev)}
                className={`py-2 px-3.5 rounded-2xl text-xs font-bold transition flex items-center gap-1.5 border shadow-2xs ${
                  showRightPanel
                    ? "bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100"
                    : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                }`}
                title={showRightPanel ? "Collapse Controls & Agent Breakdown" : "Expand Controls & Agent Breakdown"}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-purple-600" />
                <span>{showRightPanel ? "Hide Breakdown" : "Breakdown & Controls"}</span>
                {showRightPanel ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            {/* Preview Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 bg-white px-4 py-2.5 rounded-2xl border border-slate-200 shadow-xs no-print">
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`h-2.5 w-2.5 rounded-full animate-pulse ${activePreviewTab === "notice" ? "bg-purple-600" : "bg-rose-600"}`} />
                <span className="text-xs font-black text-slate-800 uppercase tracking-wide">
                  {activePreviewTab === "notice" ? "District Notice Preview" : "Agent Proof Annexure"}
                </span>
                <span className="px-2 py-0.5 rounded-lg bg-blue-50 text-blue-700 font-mono text-[11px] font-bold">
                  {letterAgentCode || "030409"}
                </span>
                <div
                  className="flex items-center gap-1 bg-purple-50 px-2 py-0.5 rounded-lg border border-purple-200"
                  title="Anchor date (Click to change)"
                >
                  <Calendar className="w-3 h-3 text-purple-600" />
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => {
                      const d = e.target.value;
                      if (d) {
                        setSelectedDate(d);
                        clearParsedResults();
                        setExcludedAgents(new Set());
                      }
                    }}
                    className="bg-transparent text-purple-800 font-mono text-[11px] font-bold border-none p-0 focus:outline-none cursor-pointer"
                  />
                </div>
                {isSilva && showDigitalSignatures && (
                  <span className="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[10px] flex items-center gap-1">
                    <span>Stamp &amp; Sign Active ✓</span>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {/* Re-fetch Returns Button */}
                <button
                  type="button"
                  disabled={isFetchingDateReturns || dbReturnFiles.length === 0}
                  onClick={() => fetchAndProcessReturnsForDate(selectedDate, dbReturnFiles)}
                  className="p-2 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold transition flex items-center gap-1"
                  title="Re-fetch actual returns for this date from database"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isFetchingDateReturns ? "animate-spin text-purple-600" : ""}`} />
                  <span className="text-[11px] font-semibold text-slate-600">Refresh</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (showRightPanel && rightPanelTab === "fields") {
                      setShowRightPanel(false);
                    } else {
                      setShowRightPanel(true);
                      setRightPanelTab("fields");
                    }
                  }}
                  className={`p-2 rounded-xl border text-xs font-bold transition flex items-center gap-1 ${
                    showRightPanel && rightPanelTab === "fields"
                      ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                      : "bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200"
                  }`}
                  title="Customize Letter Text & Fields on Right Panel"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Fields</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (showRightPanel && rightPanelTab === "styling") {
                      setShowRightPanel(false);
                    } else {
                      setShowRightPanel(true);
                      setRightPanelTab("styling");
                    }
                  }}
                  className={`p-2 rounded-xl border text-xs font-bold transition flex items-center gap-1 ${
                    showRightPanel && rightPanelTab === "styling"
                      ? "bg-purple-600 text-white border-purple-600 shadow-xs"
                      : "bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200"
                  }`}
                  title="Customize Fonts, Line Heights, Margins, Signatures on Right Panel"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Styles</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (showRightPanel && rightPanelTab === "data") {
                      setShowRightPanel(false);
                    } else {
                      setShowRightPanel(true);
                      setRightPanelTab("data");
                    }
                  }}
                  className={`p-2 rounded-xl border text-xs font-bold transition flex items-center gap-1 ${
                    showRightPanel && rightPanelTab === "data"
                      ? "bg-slate-900 text-white border-slate-900 shadow-xs"
                      : "bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200"
                  }`}
                  title="View Return Controls, KPIs & Agents Table on Right Panel"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Data</span>
                </button>

                <button
                  type="button"
                  onClick={handlePrintActive}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-bold transition shadow-xs flex items-center gap-1.5"
                  title={`Print ${activePreviewTab === "notice" ? "Notice Letter" : "Proof Annexure"}`}
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print</span>
                </button>

                <button
                  type="button"
                  disabled={isDownloadingLetter}
                  onClick={handleDownloadActivePdf}
                  className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold transition shadow-xs flex items-center gap-1.5"
                  title={`Download ${getPdfBaseName(activePreviewTab === "notice" ? "notice" : "proof")}.pdf`}
                >
                  {isDownloadingLetter ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>PDF</span>
                </button>

                <button
                  type="button"
                  onClick={handlePrintBoth}
                  className="px-3 py-1.5 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold transition shadow-xs flex items-center gap-1.5"
                  title="Print both Notice Letter and Proof Annexure as a multi-page bundle"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Bundle</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowEmailModal(true)}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition shadow-xs flex items-center gap-1.5"
                  title="Email Notice & Proof to rumeshdlb@gmail.com (CC: mou@dlb.lk)"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>Email</span>
                </button>
              </div>
            </div>

            {/* Pristine A4 Document Sheets Container */}
            <div className="overflow-x-auto rounded-3xl p-1 bg-slate-200/60 shadow-inner flex flex-col items-center gap-6 print-clean-container">
              {/* Sheet 1: Official District Distributor Return Notice Letter */}
              <div
                ref={previewSheetRef}
                id="letter-preview-document"
                className={`w-full max-w-[595px] bg-white rounded-sm shadow-2xl text-slate-900 dynamic-doc-spacing ${
                  activePreviewTab === "notice" || printBundle ? "block printable-preview-doc" : "hidden"
                }`}
                style={{
                  minHeight: "780px",
                  fontSize: `${docFontSize}px`,
                  lineHeight: docLineHeight,
                  padding: `${docPaddingY}px ${docPaddingX}px`,
                  fontFamily: docFontFamilyValue,
                  ['--doc-section-gap' as any]: `${docSectionSpacing}px`,
                  ['--print-padding' as any]: `${Math.max(16, Math.round((docPaddingY / 26) * 18))}mm ${Math.max(18, Math.round((docPaddingX / 34) * 20))}mm ${Math.max(14, Math.round((docPaddingY / 26) * 16))}mm ${Math.max(18, Math.round((docPaddingX / 34) * 20))}mm`,
                  ['--doc-font-size' as any]: `${(docFontSize * 0.85).toFixed(1)}pt`,
                  ['--doc-line-height' as any]: `${docLineHeight}`,
                  ['--doc-font-family' as any]: docFontFamilyValue,
                }}
              >
                {/* 1. Top Section: Address Blocks */}
                <div className="flex justify-between items-start gap-4">
                  {/* Top Left: Recipient (Lowered for formal letter layout) */}
                  <div className="text-left space-y-0.5 leading-snug pt-4 sm:pt-5">
                    <div className="font-normal">සභාපතිතුමා,</div>
                    <div className="font-normal">සංවර්ධන ලොතරැයි මණ්ඩලය,</div>
                    <div className="font-normal">කොළඹ 02.</div>
                  </div>

                  {/* Top Right: Agent Address */}
                  <div className="text-right space-y-0.5 leading-snug">
                    <div className="font-normal">{letterAgentName},</div>
                    <div className="font-normal">{letterAddressLine1}</div>
                    <div className="font-normal">{letterAddressLine2}</div>
                    <div className="font-normal">{letterDistrict}.</div>
                  </div>
                </div>

                {/* 2. Subject Line */}
                <div className="text-center pt-2 pb-0.5">
                  <h2 className="font-bold text-[13px] sm:text-[14px] underline inline-block tracking-normal">
                    අනුමත ප්‍රතිශතය ඉක්මවා සිදුකරන ආපසු එවුම් (Return) සම්බන්ධව දැනුම් දීම.
                  </h2>
                </div>

                {/* 3. Intro Sentence with Dynamic Year, Month, Day */}
                <div className="text-justify leading-relaxed pt-1">
                  <span>ඉහත නම සඳහන් </span>
                  <span className="font-bold underline px-0.5">{letterDistrict}</span>
                  <span> දිස්ත්‍රික්කයේ බෙදාහැරීමේ අලෙවි නියෝජිතයෙකු වන මාගේ </span>
                  <span className="font-bold">{sinhalaDate.year}</span>
                  <span> වර්ෂයේ </span>
                  <span className="font-bold underline px-1">{sinhalaDate.month}</span>
                  <span> මස </span>
                  <span className="font-bold underline px-1">{sinhalaDate.day}</span>
                  <span> දිනට ආපසු එවුම් ප්‍රමාණය පහත පරිදි වේ.</span>
                </div>

                {/* 4. Official 9-Lottery Table */}
                <div className="pt-1">
                  <table className="w-full border-collapse border border-slate-800 text-[12px] sm:text-[12.5px]">
                    <thead>
                      <tr className="border-b border-slate-800 text-center font-bold">
                        <th className="border-r border-slate-800 py-1.5 px-3 text-left w-[60%]">
                          ලොතරැයි වර්ගය
                        </th>
                        <th className="py-1.5 px-3 text-center w-[40%]">
                          ආපසු එවුම් ප්‍රමාණය (පොත්)
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {OFFICIAL_SINHALA_LOTTERIES.map((lottery, idx) => {
                        const qty = lotteryBookQtys[lottery] ?? "";
                        return (
                          <tr key={lottery} className="border-b border-slate-800">
                            <td className="border-r border-slate-800 py-1 px-3">
                              <span className="inline-block w-4 font-mono text-[11px] text-slate-600">
                                {idx + 1}
                              </span>
                              <span className="font-semibold text-slate-900">{lottery}</span>
                            </td>
                            <td className="py-0.5 px-2 text-center font-mono">
                              <input
                                type="text"
                                value={qty}
                                placeholder="—"
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setLotteryBookQtys((prev) => ({
                                    ...prev,
                                    [lottery]: val,
                                  }));
                                }}
                                className="w-full text-center bg-transparent focus:bg-blue-50/50 rounded py-0.5 text-[14px] sm:text-[15px] font-bold font-mono text-slate-950 outline-none tracking-wide"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* 5. Reasons Section */}
                <div className="space-y-1.5 pt-0.5 leading-relaxed">
                  <div>ඒ සඳහා පහත සඳහන් හේතුන් බලපා ඇති බව තහවුරු කරමි.</div>
                  {letterReason ? (
                    <div className="text-slate-800 font-medium px-1 py-0.5 border-b border-dotted border-slate-600 min-h-[20px]">
                      {letterReason}
                    </div>
                  ) : (
                    <div className="border-b border-dotted border-slate-400 h-3.5 w-full" />
                  )}
                  <div className="pt-0.5">
                    ඉහත සඳහන් හේතුන් සලකා බලා මාගේ කොමිස් මුදල කපා නොහරින ලෙස ඉල්ලා සිටිමි.
                  </div>
                </div>

                {/* 6. Agent Signature & Seal Block */}
                <div
                  className="flex justify-between items-start text-[0.95em]"
                  style={{ paddingTop: `${sigTopSpace}px` }}
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">අත්සන:</span>
                      <div className="relative inline-block w-48">
                        {isSilva && showDigitalSignatures && (
                          <img
                            src="/signatures/silva-signature.png"
                            alt="S. W. O. Silva Signature"
                            className="absolute mix-blend-multiply pointer-events-none select-none"
                            style={{
                              top: `${sigOffsetY}px`,
                              left: "12px",
                              width: `${sigScale}px`,
                              height: "auto",
                            }}
                          />
                        )}
                        <span className="block w-full border-b border-dotted border-slate-700"></span>
                      </div>
                    </div>
                    <div>
                      <span>නම: </span>
                      <span className="font-bold underline">{letterAgentName}</span>
                      <span className="font-mono text-xs text-slate-700"> ({letterAgentCode})</span>
                    </div>
                  </div>
                  <div className="text-right -mt-2 pb-1">
                    {isSilva && showDigitalSignatures ? (
                      <img
                        src="/signatures/silva-seal.png"
                        alt="S. W. O. Silva Rubber Stamp"
                        className="mix-blend-multiply select-none pointer-events-none opacity-95 inline-block"
                        style={{
                          width: `${stampScale}px`,
                          height: "auto",
                          transform: `rotate(${stampRotation}deg)`,
                        }}
                      />
                    ) : (
                      <span className="text-xs text-slate-600 font-semibold">රබර් මුද්‍රාව</span>
                    )}
                  </div>
                </div>

                {/* Divider Line */}
                <hr className="border-t border-slate-700 my-1.5" />

                {/* 7. Field Officer Recommendation */}
                <div className="space-y-2 text-[0.95em]">
                  <div className="font-bold text-[1.05em] text-slate-900">ක්ෂේත්‍ර නිලධාරී නිර්දේශය</div>
                  <div className="text-justify leading-relaxed text-slate-800">
                    මෙම බෙදාහැරීමේ අලෙවි නියෝජිත මහතාගේ ඉහත සඳහන් දිනට අදාලව අනුමත ප්‍රතිශතය ඉක්මවා ආපසු එවුම් ඉහළ යාම පිලිබඳ ඉදිරිපත්කර ඇති හේතුන් සාධාරණ බව තහවුරු කරමි./ නොකරමි.
                  </div>
                  <div className="text-slate-700 font-medium">කලාප කළමනාකරු / අලෙවි ප්‍රවර්ධන සහකාර</div>

                  <div
                    className="flex justify-between items-end"
                    style={{ paddingTop: `${officerSigSpace}px` }}
                  >
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <span>අත්සන:</span>
                        <span className="inline-block w-48 border-b border-dotted border-slate-700"></span>
                      </div>
                      <div>
                        <span>නම: </span>
                        <span className="font-bold">{letterOfficerName}</span>
                      </div>
                    </div>
                    <div className="text-right pb-1">
                      <span className="text-xs text-slate-600 font-semibold">රබර් මුද්‍රාව</span>
                    </div>
                  </div>
                </div>

                {/* Divider Line */}
                <hr className="border-t border-slate-700 my-2" />

                {/* 8. Management Approval */}
                <div
                  className="space-y-1 pt-0.5 text-[0.95em]"
                  style={{ pageBreakInside: "avoid", breakInside: "avoid" }}
                >
                  <div className="font-medium text-slate-900">කොමිස් මුදල කපා හැරීම අත්හිටුවීම අනුමත කරමි / නොකරමි.</div>
                  <div
                    className="flex justify-between items-end"
                    style={{ paddingTop: `${approvalSpace}px` }}
                  >
                    <div className="space-y-1">
                      <div className="border-b border-dotted border-slate-700 w-60"></div>
                      <div className="text-slate-800 font-medium text-[0.95em]">
                        නියෝජ්‍ය සාමාන්‍යාධිකාරී (අලෙවි) / සහකාර සාමාන්‍යාධිකාරී (විකුණුම්)
                      </div>
                    </div>
                    <div className="text-right text-[0.9em] text-slate-500 font-mono">
                      දිනය: ....................
                    </div>
                  </div>
                </div>
              </div>

              {/* Sheet 2: Agent Return Proof Annexure (Evidence Document) */}
              <div
                ref={proofSheetRef}
                id="proof-preview-document"
                className={`w-full max-w-[595px] bg-white rounded-sm shadow-2xl text-black dynamic-doc-spacing ${
                  activePreviewTab === "proof" || printBundle ? "block printable-preview-doc" : "hidden"
                }`}
                style={{
                  minHeight: "780px",
                  fontSize: `${docFontSize}px`,
                  lineHeight: docLineHeight,
                  padding: `${docPaddingY}px ${docPaddingX}px`,
                  fontFamily: docFontFamilyValue,
                  ['--doc-section-gap' as any]: `${docSectionSpacing}px`,
                  ['--print-padding' as any]: `${Math.max(16, Math.round((docPaddingY / 26) * 18))}mm ${Math.max(18, Math.round((docPaddingX / 34) * 20))}mm ${Math.max(14, Math.round((docPaddingY / 26) * 16))}mm ${Math.max(18, Math.round((docPaddingX / 34) * 20))}mm`,
                  ['--doc-font-size' as any]: `${(docFontSize * 0.85).toFixed(1)}pt`,
                  ['--doc-line-height' as any]: `${docLineHeight}`,
                  ['--doc-font-family' as any]: docFontFamilyValue,
                }}
              >
                {/* Title */}
                <div className="text-center pb-2 border-b border-black">
                  <h2 className="font-bold text-[1.15em] text-black">
                    {annexureTitle}
                  </h2>
                  <div className="text-[0.9em] text-black font-sans mt-0.5">
                    දිනය: {selectedDate} | දිස්ත්‍රික් නියෝජිත: {letterAgentCode} ({letterAgentName})
                  </div>
                </div>

                {/* Pure Black & White Table */}
                <div className="pt-1">
                  {proofListRows.length === 0 ? (
                    <div className="p-8 text-center text-xs text-black border border-black bg-white">
                      <div className="font-bold">සාක්ෂි ලේඛනයට නියෝජිතයින් තෝරා නොමැත</div>
                      <p className="text-[11px] mt-1">
                        කරුණාකර දකුණු පස ඇති වගුවෙන් නියෝජිතයින් ඉදිරියේ ඇති checkbox ලකුණු කරන්න (Tick agents to include).
                      </p>
                    </div>
                  ) : (
                    <table className="w-full border-collapse border border-black text-[0.92em] text-black bg-white">
                      <thead>
                        <tr className="border-b border-black bg-white text-center font-bold text-black">
                          <th className="border border-black py-1.5 px-1.5 w-[7%]">#</th>
                          <th className="border border-black py-1.5 px-2 text-left w-[18%]">නියෝජිත අංකය</th>
                          <th className="border border-black py-1.5 px-2 text-left w-[33%]">නියෝජිත නම</th>
                          <th className="border border-black py-1.5 px-2 text-right w-[14%]">විකිණුම්</th>
                          <th className="border border-black py-1.5 px-2 text-right w-[14%]">ආපසු</th>
                          <th className="border border-black py-1.5 px-2 text-right w-[14%]">ප්‍රතිශතය %</th>
                        </tr>
                      </thead>
                      <tbody className="bg-white text-black font-mono">
                        {proofListRows.map((r) => (
                          <tr key={r.agentCode} className="border-b border-black bg-white">
                            <td className="border border-black py-1 px-1.5 text-center text-black">
                              {r.rank}
                            </td>
                            <td className="border border-black py-1 px-2 font-bold text-black">
                              {r.agentCode}
                            </td>
                            <td
                              className="border border-black py-1 px-2 font-sans font-medium text-black truncate max-w-[130px] text-left"
                              title={r.agentName}
                            >
                              {r.agentName || "—"}
                            </td>
                            <td className="border border-black py-1 px-2 text-right text-black">
                              {r.salesQty.toLocaleString()}
                            </td>
                            <td className="border border-black py-1 px-2 text-right font-bold text-black">
                              {r.returnQty.toLocaleString()}
                            </td>
                            <td className="border border-black py-1 px-2 text-right font-bold text-black">
                              {r.returnPct.toFixed(2)}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 border-black font-bold bg-white text-black font-mono text-[11px]">
                          <td colSpan={3} className="border border-black py-1.5 px-2 text-right font-sans">
                            මුළු එකතුව (Total):
                          </td>
                          <td className="border border-black py-1.5 px-2 text-right font-mono">
                            {proofTotals.sales.toLocaleString()}
                          </td>
                          <td className="border border-black py-1.5 px-2 text-right font-bold font-mono">
                            {proofTotals.returns.toLocaleString()}
                          </td>
                          <td className="border border-black py-1.5 px-2 text-right font-bold font-mono">
                            {proofTotals.returnPct.toFixed(2)}%
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  )}
                </div>

                {/* Verification Sign-off */}
                <div
                  className="text-black space-y-4 text-[0.95em]"
                  style={{ paddingTop: `${sigTopSpace}px` }}
                >
                  <div className="text-justify text-black">
                    ඉහත දැක්වෙන්නේ මාගේ බෙදාහැරීමේ ප්‍රදේශයේ අදාළ දිනට ආපසු එවුම් (Return) සිදුකළ අලෙවි නියෝජිතයින්ගේ සත්‍ය තොරතුරු බවට සහතික කරමි. මෙම තොරතුරු නිල ලිපියට සාක්ෂි අනුබද්ධයක් (Proof Attachment) ලෙස ඉදිරිපත් කරමි.
                  </div>
                  <div
                    className="flex justify-end items-end gap-5"
                    style={{ paddingTop: `${Math.round(sigTopSpace * 0.7)}px` }}
                  >
                    <div className="text-center space-y-1">
                      <div className="relative w-48 mx-auto">
                        {isSilva && showDigitalSignatures && (
                          <img
                            src="/signatures/silva-signature.png"
                            alt="S. W. O. Silva Signature"
                            className="absolute mix-blend-multiply pointer-events-none select-none"
                            style={{
                              top: `${sigOffsetY}px`,
                              left: "16px",
                              width: `${sigScale}px`,
                              height: "auto",
                            }}
                          />
                        )}
                        <div className="border-b border-dotted border-black w-full" />
                      </div>
                      <div className="font-bold text-black">දිස්ත්‍රික් බෙදාහැරීමේ අලෙවි නියෝජිත</div>
                      <div className="text-[10px] text-black font-mono">({letterAgentName} - {letterAgentCode})</div>
                    </div>
                    {isSilva && showDigitalSignatures && (
                      <div className="shrink-0 -mb-1">
                        <img
                          src="/signatures/silva-seal.png"
                          alt="S. W. O. Silva Rubber Stamp"
                          className="mix-blend-multiply select-none pointer-events-none opacity-95"
                          style={{
                            width: `${Math.round(stampScale * 0.9)}px`,
                            height: "auto",
                            transform: `rotate(${stampRotation}deg)`,
                          }}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {!showRightPanel && (
              <div className="w-full text-center py-2 no-print">
                <button
                  type="button"
                  onClick={() => setShowRightPanel(true)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-white border border-slate-200 hover:border-purple-300 hover:bg-purple-50/70 text-slate-700 hover:text-purple-700 text-xs font-bold shadow-xs transition group"
                >
                  <SlidersHorizontal className="w-4 h-4 text-purple-600 group-hover:scale-110 transition-transform" />
                  <span>Expand Controls &amp; All Agents Breakdown</span>
                  <ChevronDown className="w-4 h-4 text-slate-400 group-hover:text-purple-600" />
                </button>
              </div>
            )}
          </div>

          {/* =========================================================
              RIGHT SIDE: REST COMPONENTS (CONTROLS, STYLING, FIELDS & AGENTS TABLE)
              ========================================================= */}
          {showRightPanel && (
            <div
              className={`space-y-4 no-print animate-in fade-in duration-200 w-full ${
                rightPanelTab === "data"
                  ? "lg:col-span-7 xl:col-span-7"
                  : "lg:col-span-6 xl:col-span-6"
              }`}
            >
              {/* Right Panel Main Header & Tabs */}
              <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-xs flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setRightPanelTab("styling")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                      rightPanelTab === "styling"
                        ? "bg-purple-600 text-white shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Styles &amp; Spacing</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightPanelTab("fields")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                      rightPanelTab === "fields"
                        ? "bg-blue-600 text-white shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <Settings className="w-3.5 h-3.5" />
                    <span>Letter Details</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightPanelTab("data")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                      rightPanelTab === "data"
                        ? "bg-slate-900 text-white shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Data &amp; Agents ({allAgentResults.length})</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  {rightPanelTab === "styling" && (
                    <>
                      {styleSavedNotice ? (
                        <span className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1 animate-in fade-in">
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Auto-Saved as Default ✓</span>
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-400 font-semibold hidden sm:inline">
                          Styles auto-save on change
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={resetDocStyles}
                        className="px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:text-purple-700 bg-slate-100 hover:bg-purple-50 rounded-lg border border-slate-200 transition flex items-center gap-1"
                        title="Reset all font sizes, line heights, paddings and signature spacings to 1-page fit defaults"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>1-Page Fit Defaults</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowRightPanel(false)}
                    className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition font-bold"
                    title="Close panel"
                  >
                    ✕
                  </button>
                </div>
              </div>

              {/* TAB 1: STYLES & SPACING */}
              {rightPanelTab === "styling" && (
                <div className="space-y-4 animate-in fade-in duration-150">
                  {/* 1. Font Style & Typography Card */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3.5 shadow-xs">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                      <span className="text-xs font-black uppercase tracking-wide text-slate-800 flex items-center gap-1.5">
                        <Type className="w-4 h-4 text-purple-600" />
                        <span>Font Style &amp; Typography</span>
                      </span>
                      <span className="text-[10px] font-mono font-bold text-purple-700 bg-purple-50 border border-purple-200 px-2 py-0.5 rounded-lg">
                        {docFontFamily} · {docFontSize}px · {docLineHeight}x
                      </span>
                    </div>

                    {/* Font Family Selection */}
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1.5">
                        Font Family (අකුරු විලාසය)
                      </label>
                      <div className="grid grid-cols-3 gap-2">
                        {[
                          { id: "serif", label: "Serif (සාම්ප්‍රදායික)", desc: "Formal Noto Serif" },
                          { id: "sans", label: "Sans-Serif (නවීන)", desc: "Clean Inter / Arial" },
                          { id: "mono", label: "Monospace", desc: "Typewriter / Mono" },
                        ].map((font) => (
                          <button
                            key={font.id}
                            type="button"
                            onClick={() => setDocFontFamily(font.id as any)}
                            className={`p-2.5 rounded-xl border text-left transition ${
                              docFontFamily === font.id
                                ? "bg-purple-600 text-white border-purple-600 shadow-xs"
                                : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                            }`}
                          >
                            <div className="text-[11px] font-bold">{font.label}</div>
                            <div
                              className={`text-[9px] ${
                                docFontFamily === font.id ? "text-purple-100" : "text-slate-400"
                              }`}
                            >
                              {font.desc}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Font Size & Line Height Sliders */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
                      <div className="bg-slate-50/70 rounded-xl p-3 border border-slate-200/80">
                        <div className="flex justify-between items-center mb-1.5">
                          <label className="text-[11px] font-bold text-slate-700">
                            Font Size (අකුරු ප්‍රමාණය)
                          </label>
                          <span className="text-[10px] font-mono font-bold text-purple-700 bg-white px-1.5 py-0.5 rounded border border-slate-200">
                            {docFontSize}px
                          </span>
                        </div>
                        <input
                          type="range"
                          min="10"
                          max="16"
                          step="0.5"
                          value={docFontSize}
                          onChange={(e) => setDocFontSize(parseFloat(e.target.value))}
                          className="w-full accent-purple-600 cursor-pointer h-1.5 bg-slate-200 rounded-lg"
                        />
                        <div className="flex gap-1 mt-2">
                          {[10.5, 11, 11.5, 12, 12.5, 13.5].map((s) => (
                            <button
                              key={s}
                              type="button"
                              onClick={() => setDocFontSize(s)}
                              className={`flex-1 py-1 text-[10px] font-mono rounded-lg border transition ${
                                docFontSize === s
                                  ? "bg-purple-100 border-purple-300 text-purple-800 font-bold"
                                  : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                              }`}
                            >
                              {s}px
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="bg-slate-50/70 rounded-xl p-3 border border-slate-200/80">
                        <div className="flex justify-between items-center mb-1.5">
                          <label className="text-[11px] font-bold text-slate-700">
                            Line Height (පේළි පරතරය)
                          </label>
                          <span className="text-[10px] font-mono font-bold text-purple-700 bg-white px-1.5 py-0.5 rounded border border-slate-200">
                            {docLineHeight}x
                          </span>
                        </div>
                        <input
                          type="range"
                          min="1.20"
                          max="1.85"
                          step="0.05"
                          value={docLineHeight}
                          onChange={(e) => setDocLineHeight(parseFloat(e.target.value))}
                          className="w-full accent-purple-600 cursor-pointer h-1.5 bg-slate-200 rounded-lg"
                        />
                        <div className="flex gap-1 mt-2">
                          {[
                            { val: 1.25, label: "Tight" },
                            { val: 1.36, label: "Fit A4" },
                            { val: 1.45, label: "Normal" },
                            { val: 1.60, label: "Loose" },
                          ].map((h) => (
                            <button
                              key={h.val}
                              type="button"
                              onClick={() => setDocLineHeight(h.val)}
                              className={`flex-1 py-1 text-[10px] rounded-lg border transition ${
                                docLineHeight === h.val
                                  ? "bg-purple-100 border-purple-300 text-purple-800 font-bold"
                                  : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                              }`}
                            >
                              {h.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 2. Document Margins & Section Padding */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3.5 shadow-xs">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                      <span className="text-xs font-black uppercase tracking-wide text-slate-800">
                        Page Margins &amp; Spacing (ආන්තික පරතර)
                      </span>
                      <span className="text-[10px] font-mono font-bold text-slate-600 bg-slate-50 px-2 py-0.5 rounded border border-slate-200">
                        Side: {docPaddingX}px · Top: {docPaddingY}px · Gap: {docSectionSpacing}px
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="bg-slate-50/70 rounded-xl p-3 border border-slate-200/80">
                        <div className="flex justify-between items-center mb-1">
                          <label className="text-[10px] font-bold text-slate-600">Side Margins (පැති)</label>
                          <span className="text-[10px] font-mono text-purple-700 font-bold">{docPaddingX}px</span>
                        </div>
                        <input
                          type="range"
                          min="16"
                          max="64"
                          step="2"
                          value={docPaddingX}
                          onChange={(e) => setDocPaddingX(parseInt(e.target.value, 10))}
                          className="w-full accent-purple-600 cursor-pointer h-1.5 bg-slate-200 rounded-lg"
                        />
                      </div>

                      <div className="bg-slate-50/70 rounded-xl p-3 border border-slate-200/80">
                        <div className="flex justify-between items-center mb-1">
                          <label className="text-[10px] font-bold text-slate-600">Top/Btm Margins (ඉහළ/පහළ)</label>
                          <span className="text-[10px] font-mono text-purple-700 font-bold">{docPaddingY}px</span>
                        </div>
                        <input
                          type="range"
                          min="14"
                          max="50"
                          step="2"
                          value={docPaddingY}
                          onChange={(e) => setDocPaddingY(parseInt(e.target.value, 10))}
                          className="w-full accent-purple-600 cursor-pointer h-1.5 bg-slate-200 rounded-lg"
                        />
                      </div>

                      <div className="bg-slate-50/70 rounded-xl p-3 border border-slate-200/80">
                        <div className="flex justify-between items-center mb-1">
                          <label className="text-[10px] font-bold text-slate-600">Section Gap (හිඩැස)</label>
                          <span className="text-[10px] font-mono text-purple-700 font-bold">{docSectionSpacing}px</span>
                        </div>
                        <input
                          type="range"
                          min="4"
                          max="24"
                          step="1"
                          value={docSectionSpacing}
                          onChange={(e) => setDocSectionSpacing(parseInt(e.target.value, 10))}
                          className="w-full accent-purple-600 cursor-pointer h-1.5 bg-slate-200 rounded-lg"
                        />
                      </div>
                    </div>
                  </div>

                  {/* 3. Signature & Stamp Layout */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3.5 shadow-xs">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                      <span className="text-xs font-black uppercase tracking-wide text-slate-800">
                        Signature &amp; Stamp Layout (අත්සන හා රබර් මුද්‍රාව)
                      </span>
                      {isSilva && showDigitalSignatures && (
                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                          Digital Seal Active ✓
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="bg-slate-50/70 rounded-xl p-3 border border-slate-200/80">
                        <div className="flex justify-between items-center mb-1">
                          <label className="text-[10px] font-bold text-slate-600">Signature Size (අත්සනේ විශාලත්වය)</label>
                          <span className="text-[10px] font-mono text-purple-700 font-bold">{sigScale}px</span>
                        </div>
                        <input
                          type="range"
                          min="80"
                          max="220"
                          step="5"
                          value={sigScale}
                          onChange={(e) => setSigScale(parseInt(e.target.value, 10))}
                          className="w-full accent-purple-600 cursor-pointer h-1.5 bg-slate-200 rounded-lg"
                        />
                      </div>

                      <div className="bg-slate-50/70 rounded-xl p-3 border border-slate-200/80">
                        <div className="flex justify-between items-center mb-1">
                          <label className="text-[10px] font-bold text-slate-600">Signature Offset (ඉහළ/පහළ)</label>
                          <span className="text-[10px] font-mono text-purple-700 font-bold">{sigOffsetY}px</span>
                        </div>
                        <input
                          type="range"
                          min="-75"
                          max="0"
                          step="2"
                          value={sigOffsetY}
                          onChange={(e) => setSigOffsetY(parseInt(e.target.value, 10))}
                          className="w-full accent-purple-600 cursor-pointer h-1.5 bg-slate-200 rounded-lg"
                        />
                      </div>

                      <div className="bg-slate-50/70 rounded-xl p-3 border border-slate-200/80">
                        <div className="flex justify-between items-center mb-1">
                          <label className="text-[10px] font-bold text-slate-600">Signature Space (ඉහළ පරතරය)</label>
                          <span className="text-[10px] font-mono text-purple-700 font-bold">{sigTopSpace}px</span>
                        </div>
                        <input
                          type="range"
                          min="2"
                          max="30"
                          step="2"
                          value={sigTopSpace}
                          onChange={(e) => setSigTopSpace(parseInt(e.target.value, 10))}
                          className="w-full accent-purple-600 cursor-pointer h-1.5 bg-slate-200 rounded-lg"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                      <div className="bg-slate-50/70 rounded-xl p-3 border border-slate-200/80">
                        <div className="flex justify-between items-center mb-1">
                          <label className="text-[10px] font-bold text-slate-600">Stamp Size (මුද්‍රාවේ විශාලත්වය)</label>
                          <span className="text-[10px] font-mono text-purple-700 font-bold">{stampScale}px</span>
                        </div>
                        <input
                          type="range"
                          min="90"
                          max="220"
                          step="5"
                          value={stampScale}
                          onChange={(e) => setStampScale(parseInt(e.target.value, 10))}
                          className="w-full accent-purple-600 cursor-pointer h-1.5 bg-slate-200 rounded-lg"
                        />
                      </div>

                      <div className="bg-slate-50/70 rounded-xl p-3 border border-slate-200/80">
                        <div className="flex justify-between items-center mb-1">
                          <label className="text-[10px] font-bold text-slate-600">Stamp Tilt / Rotation (ඇලවීම)</label>
                          <span className="text-[10px] font-mono text-purple-700 font-bold">{stampRotation}°</span>
                        </div>
                        <input
                          type="range"
                          min="-10"
                          max="10"
                          step="1"
                          value={stampRotation}
                          onChange={(e) => setStampRotation(parseInt(e.target.value, 10))}
                          className="w-full accent-purple-600 cursor-pointer h-1.5 bg-slate-200 rounded-lg"
                        />
                      </div>

                      <div className="bg-slate-50/70 rounded-xl p-3 border border-slate-200/80">
                        <div className="flex justify-between items-center mb-1">
                          <label className="text-[10px] font-bold text-slate-600">Officer Sig Space (නිලධාරී හිඩැස)</label>
                          <span className="text-[10px] font-mono text-purple-700 font-bold">{officerSigSpace}px</span>
                        </div>
                        <input
                          type="range"
                          min="8"
                          max="44"
                          step="2"
                          value={officerSigSpace}
                          onChange={(e) => setOfficerSigSpace(parseInt(e.target.value, 10))}
                          className="w-full accent-purple-600 cursor-pointer h-1.5 bg-slate-200 rounded-lg"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: LETTER DETAILS & FIELDS */}
              {rightPanelTab === "fields" && (
                <div className="rounded-2xl border border-blue-200 bg-white p-5 space-y-4 text-xs animate-in fade-in duration-150 shadow-xs">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                    <span className="text-xs font-black uppercase tracking-wide text-slate-800 flex items-center gap-1.5">
                      <Settings className="w-4 h-4 text-blue-600" />
                      <span>Letter Details &amp; Metadata</span>
                    </span>
                    <span className="text-[10px] font-mono font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-lg">
                      District: {letterDistrict}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">District Distributor (නම)</label>
                      <input
                        type="text"
                        value={letterAgentName}
                        onChange={(e) => setLetterAgentName(e.target.value)}
                        className="w-full bg-slate-50 focus:bg-white rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">Distributor Code (අංකය)</label>
                      <input
                        type="text"
                        value={letterAgentCode}
                        onChange={(e) => setLetterAgentCode(e.target.value)}
                        className="w-full bg-slate-50 focus:bg-white rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono font-bold focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">Address Line 1</label>
                      <input
                        type="text"
                        value={letterAddressLine1}
                        onChange={(e) => setLetterAddressLine1(e.target.value)}
                        className="w-full bg-slate-50 focus:bg-white rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">Address Line 2</label>
                      <input
                        type="text"
                        value={letterAddressLine2}
                        onChange={(e) => setLetterAddressLine2(e.target.value)}
                        className="w-full bg-slate-50 focus:bg-white rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">District / City</label>
                      <input
                        type="text"
                        value={letterDistrict}
                        onChange={(e) => setLetterDistrict(e.target.value)}
                        className="w-full bg-slate-50 focus:bg-white rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">Officer Name</label>
                      <input
                        type="text"
                        value={letterOfficerName}
                        onChange={(e) => setLetterOfficerName(e.target.value)}
                        className="w-full bg-slate-50 focus:bg-white rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      {activePreviewTab === "notice" ? (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                              <span>Reason for Return (හේතුව)</span>
                              <span className="text-[10px] font-semibold text-purple-700 bg-purple-50 px-1.5 py-0.5 rounded border border-purple-200">
                                {enableSinglish ? "🔤 Singlish Auto-Typing ON" : "English / Sinhala"}
                              </span>
                            </label>
                            <button
                              type="button"
                              onClick={() => setEnableSinglish((prev) => !prev)}
                              className={`px-2 py-0.5 rounded text-[10px] font-bold border transition ${
                                enableSinglish
                                  ? "bg-purple-600 text-white border-purple-600 shadow-2xs"
                                  : "bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200"
                              }`}
                              title="When enabled, typing in English phonetics automatically converts to Sinhala in real-time"
                            >
                              {enableSinglish ? "Singlish: ON ✓" : "Singlish: OFF"}
                            </button>
                          </div>
                          <input
                            type="text"
                            value={letterReason}
                            onKeyDown={(e) => {
                              if (!enableSinglish) return;

                              // Toggle mode with Ctrl + Space
                              if (e.code === "Space" && e.ctrlKey) {
                                e.preventDefault();
                                setEnableSinglish((prev) => !prev);
                                return;
                              }

                              // Pass through system hotkeys (Ctrl+C, Ctrl+V, Alt, Meta, Tab, etc.)
                              if (e.ctrlKey || e.metaKey || e.altKey) return;

                              // Handle Space and Punctuation (auto-correct preceding phonetic word)
                              if (
                                e.key === " " ||
                                e.key === "Spacebar" ||
                                e.key === "," ||
                                e.key === "." ||
                                e.key === ")" ||
                                e.key === "(" ||
                                e.key === "-" ||
                                e.key === "/" ||
                                e.key === "Enter"
                              ) {
                                e.preventDefault();
                                const input = e.currentTarget;
                                const start = input.selectionStart ?? input.value.length;
                                const end = input.selectionEnd ?? input.value.length;
                                const before = input.value.substring(0, start);
                                const after = input.value.substring(end);

                                const { transformedBefore } = handleInputKeystroke(
                                  before,
                                  e.key === "Spacebar" ? " " : e.key
                                );
                                const nextVal = transformedBefore + after;
                                setLetterReason(nextVal);
                                const newPos = transformedBefore.length;
                                requestAnimationFrame(() => {
                                  input.setSelectionRange(newPos, newPos);
                                });
                                return;
                              }

                              // Handle single English character keystrokes (phonetic transliteration)
                              if (e.key.length === 1 && /^[a-zA-Z\\`~]$/.test(e.key)) {
                                e.preventDefault();
                                const input = e.currentTarget;
                                const start = input.selectionStart ?? input.value.length;
                                const end = input.selectionEnd ?? input.value.length;
                                const before = input.value.substring(0, start);
                                const after = input.value.substring(end);

                                const { transformedBefore } = handleInputKeystroke(before, e.key);
                                const nextVal = transformedBefore + after;
                                setLetterReason(nextVal);
                                const newPos = transformedBefore.length;
                                requestAnimationFrame(() => {
                                  input.setSelectionRange(newPos, newPos);
                                });
                                return;
                              }
                            }}
                            onPaste={(e) => {
                              if (!enableSinglish) return;
                              const pasted = e.clipboardData.getData("text");
                              if (/[a-zA-Z]/.test(pasted)) {
                                e.preventDefault();
                                const input = e.currentTarget;
                                const start = input.selectionStart ?? input.value.length;
                                const end = input.selectionEnd ?? input.value.length;
                                const before = input.value.substring(0, start);
                                const after = input.value.substring(end);
                                const converted = singlishToSinhala(pasted);
                                const nextVal = before + converted + after;
                                setLetterReason(nextVal);
                                const newPos = before.length + converted.length;
                                requestAnimationFrame(() => {
                                  input.setSelectionRange(newPos, newPos);
                                });
                              }
                            }}
                            onBlur={(e) => {
                              if (!enableSinglish) return;
                              const val = e.target.value;
                              if (val) {
                                const cleaned = singlishToSinhala(val);
                                if (cleaned !== val) {
                                  setLetterReason(cleaned);
                                }
                              }
                            }}
                            onChange={(e) => {
                              const val = e.target.value;
                              // Fallback for mobile / IME virtual keyboards
                              if (enableSinglish && /[a-zA-Z]/.test(val)) {
                                setLetterReason(singlishToSinhala(val));
                              } else {
                                setLetterReason(val);
                              }
                            }}
                            placeholder="Type in English sounds (e.g. 'ayahapath kalagunaya') → types automatically in Sinhala..."
                            className="w-full bg-slate-50 focus:bg-white rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium focus:border-purple-600 focus:outline-none"
                          />
                          <div className="flex items-center justify-between text-[10px] text-slate-500 pt-0.5">
                            <span className="flex items-center gap-1 font-medium">
                              <span
                                className={`inline-block w-1.5 h-1.5 rounded-full ${
                                  enableSinglish ? "bg-emerald-500 animate-pulse" : "bg-slate-400"
                                }`}
                              ></span>
                              {enableSinglish ? (
                                <span>
                                  Singlish Typing: Type English sounds (e.g.{" "}
                                  <strong className="text-purple-700">ayahapath kalagunaya</strong>) → automatically
                                  converts to Sinhala
                                </span>
                              ) : (
                                <span>Direct English / Sinhala mode</span>
                              )}
                            </span>
                            <span className="font-mono text-[9px] text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded">
                              Ctrl + Space
                            </span>
                          </div>
                          {/* Quick Preset Reasons */}
                          <div className="flex items-center gap-1.5 pt-0.5 flex-wrap">
                            <span className="text-[9px] text-slate-400 font-bold uppercase tracking-wider">
                              Quick Reasons:
                            </span>
                            {COMMON_RETURN_REASONS.map((reason) => (
                              <button
                                key={reason}
                                type="button"
                                onClick={() => setLetterReason(reason)}
                                className="px-2 py-0.5 rounded-lg text-[10px] font-medium bg-slate-100 hover:bg-purple-100 hover:text-purple-800 text-slate-700 border border-slate-200 transition"
                              >
                                {reason}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <div>
                          <label className="text-[11px] font-bold text-slate-700 block mb-1">Annexure Title</label>
                          <input
                            type="text"
                            value={annexureTitle}
                            onChange={(e) => setAnnexureTitle(e.target.value)}
                            className="w-full bg-slate-50 focus:bg-white rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-blue-500 focus:outline-none"
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-200 flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-800 flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showDigitalSignatures}
                        onChange={(e) => setShowDigitalSignatures(e.target.checked)}
                        className="rounded border-slate-300 text-purple-600 focus:ring-purple-500 cursor-pointer"
                      />
                      <span>Show Official Signature &amp; Rubber Stamp (S. W. O. Silva)</span>
                    </label>
                    {isSilva && (
                      <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                        Official Stamp Active ✓
                      </span>
                    )}
                  </div>

                  {/* Email Destination & Submission Block */}
                  <div className="pt-3 border-t border-slate-200 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black uppercase tracking-wide text-slate-800 flex items-center gap-1.5">
                        <Mail className="w-4 h-4 text-emerald-600" />
                        <span>Officer &amp; DLB Email Submission</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowEmailModal(true)}
                        className="px-2.5 py-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg border border-emerald-300 transition flex items-center gap-1 shadow-2xs"
                      >
                        <Send className="w-3 h-3 text-emerald-700" />
                        <span>Mail to Rumesh &amp; DLB</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                        <span className="text-slate-500 font-semibold block text-[10px]">To (Field Officer):</span>
                        <span className="font-mono font-bold text-slate-900">{emailTo}</span>
                      </div>
                      <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                        <span className="text-slate-500 font-semibold block text-[10px]">CC (Management Unit):</span>
                        <span className="font-mono font-bold text-slate-900">{emailCc}</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: DATA & AGENTS */}
              {rightPanelTab === "data" && (
                <>
                  {/* 1. Report Period & Configuration Card */}
                  <div className="rounded-3xl bg-white p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                      <div>
                        <h2 className="text-base sm:text-lg font-black text-slate-900">
                          Analysis Controls
                        </h2>
                        <p className="text-xs text-slate-500 font-medium">
                          Select anchor date; database records and returns load automatically
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        {/* Mode Selector */}
                        <div className="inline-flex rounded-2xl bg-slate-100 p-1 border border-slate-200">
                          {(["daily", "weekly", "monthly"] as const).map((mode) => (
                            <button
                              key={mode}
                              type="button"
                              onClick={() => {
                                setReportMode(mode);
                                clearParsedResults();
                                setExcludedAgents(new Set());
                              }}
                              className={`px-3 py-1.5 text-xs font-bold rounded-xl transition ${
                                reportMode === mode
                                  ? "bg-white text-slate-900 shadow-xs"
                                  : "text-slate-500 hover:text-slate-900"
                              }`}
                            >
                              {mode.toUpperCase()}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

              {/* Date Picker */}
              <div className="space-y-1.5 max-w-sm">
                <label className="text-xs font-bold text-slate-700 block flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-purple-600" />
                  Anchor Date
                </label>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => {
                    setSelectedDate(e.target.value);
                    clearParsedResults();
                    setExcludedAgents(new Set());
                  }}
                  className="w-full rounded-2xl border-2 border-slate-200 bg-white px-3.5 py-2 text-sm font-mono font-bold text-slate-900 focus:outline-none focus:border-purple-600 shadow-2xs"
                />
                <div className="text-[11px] text-slate-500">
                  Range: <span className="font-bold text-slate-700">{activeDateRange.start}</span> to{" "}
                  <span className="font-bold text-slate-700">{activeDateRange.end}</span>
                </div>
              </div>

              {/* Database Auto-Analysis Box */}
              <div className="rounded-2xl border border-purple-200 bg-purple-50/50 p-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-black text-purple-900 uppercase tracking-wide">
                    Database Files ({reportMode.toUpperCase()})
                  </span>
                  <span className="text-[11px] text-purple-700 font-semibold">
                    {activeDates.size} active matched days
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="bg-white rounded-xl p-2.5 border border-purple-100 flex justify-between items-center">
                    <span className="text-slate-600">Sales Summary:</span>
                    <span className="font-bold text-slate-900 font-mono">
                      {isLoadingDbFiles ? "…" : `${dbErpFiles.length} files`}
                    </span>
                  </div>
                  <div className="bg-white rounded-xl p-2.5 border border-purple-100 flex justify-between items-center">
                    <span className="text-slate-600">Return Files:</span>
                    <span className="font-bold text-slate-900 font-mono">
                      {isLoadingDbFiles ? "…" : `${dbReturnFiles.length} files`}
                    </span>
                  </div>
                </div>

                {/* Auto Status & Error Messages */}
                {isLoadingDbFiles || isFetchingSaved || isFetchingDateReturns ? (
                  <div className="py-2.5 px-3 rounded-xl bg-purple-100/70 border border-purple-200 text-purple-900 text-xs font-semibold flex items-center justify-center gap-2">
                    <RefreshCw className="w-4 h-4 animate-spin text-purple-700" />
                    <span>
                      {isLoadingDbFiles
                        ? `Checking database files for ${selectedDate}…`
                        : isFetchingSaved
                        ? `Automatically loading & analyzing files for ${selectedDate}…`
                        : `Populating return records for ${selectedDate}…`}
                    </span>
                  </div>
                ) : !isLoadingDbFiles && dbErpFiles.length === 0 && dbReturnFiles.length === 0 ? (
                  <div className="py-3 px-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs space-y-1">
                    <div className="flex items-center gap-1.5 font-bold">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>No files found for {selectedDate}</span>
                    </div>
                    <p className="text-[11px] text-amber-700 pl-5 leading-normal">
                      No ERP sales or return files exist in the database for this date. Please select another date from the date picker above, or upload Excel files manually below.
                    </p>
                  </div>
                ) : !isLoadingDbFiles && dbErpFiles.length > 0 && dbReturnFiles.length === 0 ? (
                  <div className="py-3 px-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>
                      Found {dbErpFiles.length} sales files, but no return files were uploaded for {selectedDate}. Return analysis requires return sheets.
                    </span>
                  </div>
                ) : !isLoadingDbFiles && dbReturnFiles.length > 0 && dbErpFiles.length === 0 ? (
                  <div className="py-3 px-3.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
                    <span>
                      Notice letter blanks updated with {dbReturnFiles.length} return files. No ERP sales summary found for {selectedDate} to calculate agent percentages.
                    </span>
                  </div>
                ) : allAgentResults.length > 0 ? (
                  <div className="py-2 px-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>
                        Analysis loaded automatically ({allAgentResults.length} agents analyzed)
                      </span>
                    </div>
                    <span className="text-[10px] text-emerald-600 font-mono">Auto Loaded ✓</span>
                  </div>
                ) : null}
              </div>



              {/* Manual File Uploads Accordion */}
              <div className="pt-2">
                <details className="text-xs group">
                  <summary className="font-bold text-slate-700 cursor-pointer hover:text-purple-700 flex items-center justify-between">
                    <span>Or upload files manually…</span>
                    <span className="text-[10px] text-slate-400 group-open:rotate-180 transition">▼</span>
                  </summary>
                  <div className="mt-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block">
                        Sales Files (.xlsx)
                      </label>
                      <input
                        type="file"
                        accept=".xlsx,.xls"
                        multiple
                        onChange={(e) => {
                          setSalesFiles(Array.from(e.target.files ?? []));
                          clearParsedResults();
                        }}
                        className="mt-1 block w-full text-xs"
                      />
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        Selected: {salesFiles.length}
                      </div>
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block">
                        Return Files (.xlsx)
                      </label>
                      <input
                        type="file"
                        accept=".xlsx,.xls"
                        multiple
                        onChange={(e) => {
                          setReturnFiles(Array.from(e.target.files ?? []));
                          clearParsedResults();
                        }}
                        className="mt-1 block w-full text-xs"
                      />
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        Selected: {returnFiles.length}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => runAnalysisForFiles(salesFiles, returnFiles)}
                      disabled={isBusy || salesFiles.length === 0}
                      className="w-full py-2 bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white font-bold rounded-xl text-xs transition"
                    >
                      {isBusy ? "Processing…" : "Analyze Uploaded Files"}
                    </button>
                  </div>
                </details>
              </div>

              {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 font-semibold">
                  {error}
                </div>
              )}
            </div>

            {/* 2. Analysis Metrics & Summary KPI Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500 block">
                  Active Agents
                </span>
                <div className="text-xl sm:text-2xl font-black font-mono text-slate-900 mt-1">
                  {overallTotals.uniqueAgents}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500 block">
                  Total Sales Qty
                </span>
                <div className="text-xl sm:text-2xl font-black font-mono text-slate-900 mt-1">
                  {overallTotals.totalSalesQty.toLocaleString()}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500 block">
                  Total Return Qty
                </span>
                <div className="text-xl sm:text-2xl font-black font-mono text-rose-700 mt-1">
                  {overallTotals.totalReturnQty.toLocaleString()}
                </div>
                {overallTotals.unassignedReturnQty > 0 && (
                  <div className="text-[10px] text-amber-700 font-semibold mt-0.5">
                    Includes {overallTotals.unassignedReturnQty.toLocaleString()} direct/unassigned
                  </div>
                )}
              </div>

              <div
                className={`rounded-2xl border p-4 shadow-2xs ${
                  overallTotals.overallReturnPct >= returnThreshold
                    ? "border-rose-300 bg-rose-50/60"
                    : "border-slate-200 bg-white"
                }`}
              >
                <span
                  className={`text-[11px] font-bold uppercase tracking-wide block ${
                    overallTotals.overallReturnPct >= returnThreshold
                      ? "text-rose-800"
                      : "text-slate-500"
                  }`}
                >
                  Overall Return %
                </span>
                <div
                  className={`text-xl sm:text-2xl font-black font-mono mt-1 ${
                    overallTotals.overallReturnPct >= returnThreshold
                      ? "text-rose-900"
                      : "text-slate-900"
                  }`}
                >
                  {overallTotals.overallReturnPct.toFixed(2)}%
                </div>
              </div>
            </div>

            {/* 3. Agents Table Card with Tick List for Proof Annexure Selection */}
            <div className="rounded-3xl bg-white border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    Agent Return Breakdown & Proof Selection
                  </h3>
                  <p className="text-xs text-slate-500">
                    Tick agents below to include in the official Proof Annexure (Attachment)
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={downloadFormat}
                    onChange={(e) => setDownloadFormat(e.target.value as "excel" | "pdf")}
                    disabled={!filteredResults.length}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold outline-none"
                  >
                    <option value="excel">Excel Summary</option>
                    <option value="pdf">PDF Summary</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleDownloadSummary}
                    disabled={!filteredResults.length}
                    className="px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-bold transition shadow-xs flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export</span>
                  </button>
                </div>
              </div>

              {/* Sleek Quick Proof Selection Toolbar */}
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mr-1">Proof List:</span>
                  <button
                    type="button"
                    onClick={handleSelectExceededProofAgents}
                    className="px-2.5 py-1 rounded-lg font-bold bg-rose-100 hover:bg-rose-200 text-rose-800 border border-rose-300 transition text-[11px] flex items-center gap-1 shadow-2xs"
                    title="Select only agents with returns exceeding threshold"
                  >
                    <span>✓ Over {returnThreshold}%</span>
                    <span className="px-1.5 py-0.2 rounded-full bg-rose-200 text-rose-900 text-[10px] font-mono">
                      {allAgentResults.filter((r) => !r.isUnassigned && r.returnPct >= returnThreshold).length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSelectAllProofAgents}
                    className="px-2.5 py-1 rounded-lg font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 transition text-[11px] shadow-2xs"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={handleClearProofAgents}
                    className="px-2.5 py-1 rounded-lg font-bold bg-white hover:bg-slate-100 text-slate-500 border border-slate-300 transition text-[11px]"
                  >
                    Clear
                  </button>
                  {waivedLotteriesList.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setExcludeWaivedLotteries((prev) => !prev)}
                      className={`px-2.5 py-1 rounded-lg font-bold border transition text-[11px] cursor-pointer ${
                        excludeWaivedLotteries
                          ? "bg-purple-100 text-purple-900 border-purple-300 shadow-2xs"
                          : "bg-amber-50 text-amber-800 border-amber-300"
                      }`}
                      title="Toggle whether board-waived lotteries are excluded from agent sales & return totals"
                    >
                      {excludeWaivedLotteries
                        ? `Waived Excluded (${waivedLotteriesList.map((id) => findLotteryInfo(id)?.name || id).join(", ")})`
                        : `All Lotteries Included`}
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-1 rounded-lg bg-purple-50 text-purple-700 font-bold text-[11px] border border-purple-200">
                    {proofSelectedAgents.size} of {filteredResults.length} in Proof
                  </span>
                  <button
                    type="button"
                    onClick={() => setActivePreviewTab("proof")}
                    className={`px-3 py-1 rounded-lg font-bold transition text-[11px] flex items-center gap-1.5 shadow-2xs ${
                      activePreviewTab === "proof"
                        ? "bg-rose-700 text-white shadow-xs"
                        : "bg-white text-rose-700 border border-rose-300 hover:bg-rose-50"
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>View Proof Preview</span>
                  </button>
                </div>
              </div>

              {excludedAgents.size > 0 && (
                <div className="px-4 py-2 bg-indigo-50 border-b border-indigo-100 text-xs flex items-center justify-between text-indigo-800 font-medium">
                  <span>{excludedAgents.size} agents currently excluded from calculations.</span>
                  <button
                    type="button"
                    onClick={() => setExcludedAgents(new Set())}
                    className="font-bold underline text-indigo-700 hover:text-indigo-900"
                  >
                    Restore all
                  </button>
                </div>
              )}

              {!filteredResults.length ? (
                <div className="p-12 text-center text-xs text-slate-500 space-y-2">
                  <FileText className="w-8 h-8 text-slate-300 mx-auto" />
                  <div className="font-semibold text-slate-700">No agents to display</div>
                  <p className="text-slate-400 max-w-sm mx-auto">
                    {allAgentResults.length > 0
                      ? "No agents to display."
                      : "Database files are automatically analyzed when available. You can also upload Excel summaries manually."}
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[10px] tracking-wider">
                        <th className="px-2.5 py-3 text-center w-10">
                          <input
                            type="checkbox"
                            checked={
                              filteredResults.length > 0 &&
                              filteredResults.every((r) => proofSelectedAgents.has(r.agentCode))
                            }
                            onChange={(e) => {
                              if (e.target.checked) {
                                handleSelectAllProofAgents();
                              } else {
                                handleClearProofAgents();
                              }
                            }}
                            className="rounded border-slate-300 text-purple-600 focus:ring-purple-500 cursor-pointer"
                            title="Toggle all filtered agents in proof"
                          />
                        </th>
                        <th className="px-3 py-3">#</th>
                        <th className="px-3 py-3">Code</th>
                        <th className="px-3 py-3">Agent Name</th>
                        <th className="px-3 py-3 text-right">Sales Qty</th>
                        <th className="px-3 py-3 text-right">Return Qty</th>
                        <th className="px-3 py-3 text-right">Return %</th>
                        <th className="px-3 py-3 text-center">In Proof Annexure</th>
                        <th className="px-2 py-3 text-center">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono">
                      {filteredResults.map((r) => {
                        const isExceeded = !r.isUnassigned && r.returnPct >= returnThreshold;
                        const isTicked = proofSelectedAgents.has(r.agentCode);

                        return (
                          <tr
                            key={r.agentCode}
                            onClick={() => handleToggleProofAgent(r.agentCode)}
                            className={`cursor-pointer transition-colors ${
                              r.isUnassigned
                                ? "bg-amber-50/70 hover:bg-amber-100/60"
                                : isTicked
                                ? "bg-purple-50/70 font-semibold"
                                : isExceeded
                                ? "bg-rose-50/30 hover:bg-rose-50/60"
                                : "hover:bg-slate-50"
                            }`}
                          >
                            <td
                              className="px-2.5 py-2.5 text-center"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <input
                                type="checkbox"
                                checked={isTicked}
                                onChange={() => handleToggleProofAgent(r.agentCode)}
                                className="rounded border-slate-300 text-purple-600 focus:ring-purple-500 cursor-pointer"
                              />
                            </td>
                            <td className="px-3 py-2.5 font-sans text-slate-400">
                              {r.isUnassigned ? "—" : r.rank}
                            </td>
                            <td className="px-3 py-2.5 font-bold text-slate-900">
                              {r.isUnassigned ? (
                                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold border border-amber-300">
                                  DIRECT
                                </span>
                              ) : (
                                r.agentCode
                              )}
                            </td>
                            <td
                              className="px-3 py-2.5 font-sans text-slate-800 font-semibold truncate max-w-[160px]"
                              title={r.agentName}
                            >
                              {r.agentName || "—"}
                            </td>
                            <td className="px-3 py-2.5 text-right text-slate-700">
                              {r.isUnassigned ? "—" : r.salesQty.toLocaleString()}
                            </td>
                            <td className="px-3 py-2.5 text-right font-bold text-rose-700">
                              {r.returnQty.toLocaleString()}
                            </td>
                            <td
                              className={`px-3 py-2.5 text-right font-black ${
                                r.isUnassigned
                                  ? "text-amber-700 font-sans text-[11px]"
                                  : isExceeded
                                  ? "text-rose-600"
                                  : "text-slate-800"
                              }`}
                            >
                              {r.isUnassigned ? "No Agent" : `${r.returnPct.toFixed(2)}%`}
                            </td>
                            <td className="px-3 py-2.5 text-center font-sans">
                              <span
                                className={`px-2 py-0.5 rounded-md text-[11px] font-bold inline-flex items-center gap-1 ${
                                  isTicked
                                    ? "bg-purple-100 text-purple-900 border border-purple-200"
                                    : "bg-slate-100 text-slate-400"
                                }`}
                              >
                                {isTicked ? (
                                  <>
                                    <Check className="w-3 h-3 text-purple-700" />
                                    <span>Included</span>
                                  </>
                                ) : (
                                  <span>Not in Proof</span>
                                )}
                              </span>
                            </td>
                            <td className="px-2 py-2.5 text-center font-sans">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setExcludedAgents((prev) => {
                                    const next = new Set(prev);
                                    next.add(r.agentCode);
                                    return next;
                                  });
                                }}
                                className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                                title="Exclude agent completely from calculations"
                              >
                                ✕
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    )}

      {/* =========================================================
          EMAIL SUBMISSION MODAL (To: rumeshdlb@gmail.com, CC: mou@dlb.lk)
          ========================================================= */}
      {showEmailModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150 no-print">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-2xl w-full p-5 sm:p-6 space-y-4 max-h-[92vh] overflow-y-auto">
            {/* Modal Header */}
            <div className="flex items-start justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-2xl bg-emerald-100 text-emerald-800">
                  <Mail className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    Email Return Notice &amp; Proof Annexure
                  </h3>
                  <p className="text-xs text-slate-500 font-medium">
                    Official email to Field Officer <span className="font-bold text-slate-700">Rumesh Bandara</span> with CC to <span className="font-bold text-slate-700">DLB MOU</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowEmailModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition font-bold"
                title="Close modal"
              >
                ✕
              </button>
            </div>

            {/* Recipient Chips & Form Fields */}
            <div className="space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">
                    To (Field Officer Email)
                  </label>
                  <div className="relative">
                    <input
                      type="email"
                      value={emailTo}
                      onChange={(e) => setEmailTo(e.target.value)}
                      className="w-full bg-slate-50 focus:bg-white rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono font-bold text-slate-900 focus:border-emerald-500 focus:outline-none"
                    />
                    <span className="absolute right-2.5 top-2 px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-100 text-emerald-800">
                      Primary
                    </span>
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">
                    CC (DLB MOU Unit)
                  </label>
                  <div className="relative">
                    <input
                      type="email"
                      value={emailCc}
                      onChange={(e) => setEmailCc(e.target.value)}
                      className="w-full bg-slate-50 focus:bg-white rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono font-bold text-slate-900 focus:border-emerald-500 focus:outline-none"
                    />
                    <span className="absolute right-2.5 top-2 px-1.5 py-0.5 rounded text-[9px] font-bold bg-blue-100 text-blue-800">
                      CC
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">
                  Subject Line
                </label>
                <input
                  type="text"
                  readOnly
                  value={emailSubject}
                  className="w-full bg-slate-100 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-800 select-all"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-bold text-slate-700">
                    Message Content (Pre-formatted Official Text)
                  </label>
                  <button
                    type="button"
                    onClick={handleCopyEmailContent}
                    className="text-[11px] font-bold text-emerald-700 hover:text-emerald-800 flex items-center gap-1 transition"
                  >
                    {copyEmailSuccess ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="font-bold">Copied to Clipboard!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Full Text</span>
                      </>
                    )}
                  </button>
                </div>
                <textarea
                  readOnly
                  rows={8}
                  value={emailBody}
                  className="w-full bg-slate-50 rounded-xl border border-slate-200 p-3 text-xs font-sans text-slate-800 select-all leading-relaxed"
                />
              </div>

              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span className="text-[11px] font-medium leading-normal">
                    Browser security prevents auto-attaching files. Click <b>Download PDF</b> below, then attach the downloaded file in your email app.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadActivePdf}
                  disabled={isDownloadingLetter}
                  className="shrink-0 px-3 py-1.5 rounded-xl bg-amber-200 hover:bg-amber-300 text-amber-950 font-bold text-xs transition flex items-center gap-1.5 shadow-2xs"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download PDF</span>
                </button>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowEmailModal(false)}
                className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-bold text-xs transition"
              >
                Close
              </button>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={handleCopyEmailContent}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition flex items-center gap-1.5 shadow-2xs"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copyEmailSuccess ? "Copied!" : "Copy Text"}</span>
                </button>

                <button
                  type="button"
                  onClick={handleSendMailto}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-bold transition flex items-center gap-1.5 shadow-2xs"
                  title="Open default desktop email app (Outlook / Windows Mail)"
                >
                  <Send className="w-3.5 h-3.5 text-blue-600" />
                  <span>Open Mail App</span>
                </button>

                <button
                  type="button"
                  onClick={handleOpenGmailWeb}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-xs"
                  title="Open Gmail in browser with pre-filled To: rumeshdlb@gmail.com, CC: mou@dlb.lk"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Send via Gmail Web</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  </div>
);
}
