// app/lib/dlbRangeMatching.ts
// Client- and server-safe types and helpers for matching live online.dlb.lk stock ranges.

export interface DlbPortalRange {
  startNo: string;
  endNo: string;
  qty: number;
}

export interface DlbPortalDrawStock {
  drawDate: string; // Original DD/MM/YYYY from DLB portal
  drawDateIso: string; // Normalized YYYY-MM-DD
  series: string;
  description: string;
  unitPrize: number;
  qty: number;
  availableQty: number;
  recommendedTrim: 1 | 2;
  availableRanges: DlbPortalRange[];
}

export interface DlbPortalGameStock {
  gameCode: string;
  description: string;
  stocks: DlbPortalDrawStock[];
}

export interface DlbPortalStocksResponse {
  locId: string;
  fetchedAt: string;
  games: DlbPortalGameStock[];
}

export type BlockLike = {
  from: string;
  to: string;
};

export function findMatchingDlbGameStock(
  games: DlbPortalGameStock[],
  gameCode: string | null | undefined
): DlbPortalGameStock | null {
  const code = (gameCode || "").trim().toUpperCase();
  if (!code) return null;
  return games.find((g) => g.gameCode.toUpperCase() === code) ?? null;
}

export function findMatchingDlbDraw(
  gameStock: DlbPortalGameStock | null,
  drawDateIso: string | null | undefined
): { exactMatch: DlbPortalDrawStock | null; allDraws: DlbPortalDrawStock[] } {
  if (!gameStock) return { exactMatch: null, allDraws: [] };
  const targetIso = (drawDateIso || "").trim();
  const exactMatch =
    (targetIso
      ? gameStock.stocks.find(
          (s) => s.drawDateIso === targetIso && s.availableRanges.length > 0
        ) ?? gameStock.stocks.find((s) => s.drawDateIso === targetIso)
      : null) ?? null;
  return { exactMatch, allDraws: gameStock.stocks };
}

export function hasEmptyBlocks(blocks: BlockLike[]): boolean {
  return blocks.every((b) => !b.from.trim() && !b.to.trim());
}

export function blocksMatchRanges(
  blocks: BlockLike[],
  ranges: DlbPortalRange[] | null | undefined
): boolean {
  if (!ranges || ranges.length === 0) return false;
  if (blocks.length !== ranges.length) return false;
  return blocks.every(
    (b, idx) =>
      b.from.trim() === ranges[idx].startNo.trim() &&
      b.to.trim() === ranges[idx].endNo.trim()
  );
}

export function detectTrimFromBarcode(
  raw: string | number | null | undefined
): { trim: 1 | 2; note: string } | null {
  if (raw == null) return null;
  const trimmed = String(raw).trim();
  if (!trimmed || !/^\d{8,9}$/.test(trimmed)) return null;

  if (trimmed.startsWith("0")) {
    return { trim: 1, note: "Auto: starts with 0 → Trim 1" };
  }
  if (trimmed.length === 8) {
    return { trim: 1, note: "Auto: 8-digit barcode (0-series) → Trim 1" };
  }
  return { trim: 2, note: "Auto: 2-digit series prefix → Trim 2" };
}

export function detectTrimFromErpRows(
  rows: unknown[][]
): { trim: 1 | 2; note: string } | null {
  if (!Array.isArray(rows)) return null;
  for (let r = 0; r < Math.min(rows.length, 40); r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;
    for (const cell of row) {
      const detected = detectTrimFromBarcode(cell as string | number | null);
      if (detected) return detected;
    }
  }
  return null;
}
