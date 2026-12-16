"use client";

import React from "react";
import { RefreshCw, ExternalLink, ChevronDown, ChevronRight } from "lucide-react";
import type { DiscrepancyItem, GameReconciliationResult } from "../lib/dlbReconciliation";

interface DlbVerifyResultRowsProps {
  res: GameReconciliationResult;
  isExpanded: boolean;
  hasDetails: boolean;
  returnMismatchQty: number;
  salesMismatchQty: number;
  overlapQty: number;
  onToggleExpand: () => void;
  onReverify: () => void;
  loading: boolean;
}

function DiscrepancyTable({
  title,
  tone,
  items,
}: {
  title: string;
  tone: "red" | "orange" | "amber";
  items: DiscrepancyItem[];
}) {
  if (items.length === 0) return null;

  const headerStyle =
    tone === "red"
      ? "bg-red-100 text-red-900 border-red-200"
      : tone === "orange"
        ? "bg-orange-100 text-orange-900 border-orange-200"
        : "bg-amber-100 text-amber-900 border-amber-200";

  const labelForCategory = (cat: DiscrepancyItem["category"]) => {
    switch (cat) {
      case "RETURN_MISSING_ON_DLB":
        return "In Return File, NOT Unsold on DLB";
      case "RETURN_EXTRA_ON_DLB":
        return "In DLB Unsold, NOT in Return File";
      case "AGENT_MISMATCH":
        return "Different Agent on DLB vs Sales Excel";
      case "MISSING_ON_DLB_SALES":
        return "In Sales Excel, Missing on DLB";
      case "EXTRA_ON_DLB_SALES":
        return "Sold on DLB, Missing in Sales Excel";
      case "ERP_SALES_OVERLAP":
        return "Duplicate Range in Sales Excel";
    }
  };

  return (
    <div className="rounded border border-gray-200 overflow-hidden bg-white">
      <div className={`px-2.5 py-1 text-[11px] font-bold border-b ${headerStyle}`}>
        {title} ({items.reduce((s, x) => s + x.qty, 0)} tickets across {items.length} range
        {items.length > 1 ? "s" : ""})
      </div>
      <table className="min-w-full text-[11px]">
        <thead className="bg-gray-50 text-gray-600">
          <tr>
            <th className="px-2.5 py-1 text-left font-medium">Start Barcode</th>
            <th className="px-2.5 py-1 text-left font-medium">End Barcode</th>
            <th className="px-2.5 py-1 text-right font-medium">Qty</th>
            <th className="px-2.5 py-1 text-left font-medium">Issue</th>
            <th className="px-2.5 py-1 text-left font-medium">Your Excel Files</th>
            <th className="px-2.5 py-1 text-left font-medium">DLB Portal Report</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {items.map((item, idx) => (
            <tr key={`${item.startText}-${item.endText}-${idx}`} className="hover:bg-gray-50">
              <td className="px-2.5 py-1 font-mono font-semibold text-gray-900">{item.startText}</td>
              <td className="px-2.5 py-1 font-mono font-semibold text-gray-900">{item.endText}</td>
              <td className="px-2.5 py-1 text-right font-bold">{item.qty}</td>
              <td className="px-2.5 py-1 font-medium text-gray-800">
                {labelForCategory(item.category)}
              </td>
              <td className="px-2.5 py-1 text-gray-700">{item.erpInfo}</td>
              <td className="px-2.5 py-1 text-gray-700">{item.dlbInfo}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function DlbVerifyResultRows({
  res,
  isExpanded,
  hasDetails,
  returnMismatchQty,
  salesMismatchQty,
  overlapQty,
  onToggleExpand,
  onReverify,
  loading,
}: DlbVerifyResultRowsProps) {
  const rowHighlight =
    res.summaryStatus === "MISMATCH" || res.summaryStatus === "PDF_ERROR"
      ? "bg-red-50/40"
      : res.summaryStatus === "OVERLAP_ONLY"
        ? "bg-amber-50/40"
        : "";

  return (
    <>
      <tr className={`hover:bg-slate-50 ${rowHighlight}`}>
        <td className="px-2.5 py-2 whitespace-nowrap">
          <div className="font-bold text-gray-900">{res.gameId}</div>
          <div className="text-[10px] text-gray-500 max-w-[170px] truncate" title={res.gameDescription}>
            {res.gameDescription}
          </div>
        </td>

        <td className="px-2.5 py-2 text-center whitespace-nowrap">
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
              res.dlbStatus === "Confirmed"
                ? "bg-emerald-100 text-emerald-800"
                : "bg-amber-100 text-amber-800"
            }`}
          >
            {res.dlbStatus || "Unknown"}
          </span>
          {res.confirmedTime && (
            <div className="text-[9px] text-gray-500 mt-0.5">{res.confirmedTime}</div>
          )}
        </td>

        <td className="px-2.5 py-2 text-right whitespace-nowrap font-mono text-[11px]">
          <span className="text-gray-700">{res.ordered.toLocaleString()}</span>
          <span className="text-gray-400 mx-1">/</span>
          <span className="text-blue-700 font-semibold">{res.dlbSold.toLocaleString()}</span>
          <span className="text-gray-400 mx-1">/</span>
          <span className="text-purple-700 font-semibold">{res.dlbUnsold.toLocaleString()}</span>
        </td>

        <td className="px-2.5 py-2 text-center whitespace-nowrap">
          {!res.hasReturnFile ? (
            <span className="text-[10px] text-gray-400">No Return file</span>
          ) : returnMismatchQty === 0 && res.pdfParsedOk ? (
            <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold">
              ✓ {res.erpReturnTotal} = {res.dlbUnsold}
            </span>
          ) : (
            <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-800 border border-red-200 text-[10px] font-bold">
              ⚠ {res.erpReturnTotal} vs {res.dlbUnsold} ({returnMismatchQty} diff)
            </span>
          )}
        </td>

        <td className="px-2.5 py-2 text-center whitespace-nowrap">
          {!res.hasSalesFile ? (
            <span className="text-[10px] text-gray-400">No Sales file</span>
          ) : salesMismatchQty === 0 && overlapQty === 0 && res.pdfParsedOk ? (
            <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold">
              ✓ {res.pdfSalesTotal} matched
            </span>
          ) : (
            <div className="flex flex-wrap items-center justify-center gap-1">
              {salesMismatchQty > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-800 border border-red-200 text-[10px] font-bold">
                  ⚠ {salesMismatchQty} mismatch
                </span>
              )}
              {overlapQty > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-semibold">
                  {overlapQty} ERP overlap
                </span>
              )}
            </div>
          )}
        </td>

        <td className="px-2.5 py-2 text-center whitespace-nowrap">
          {res.summaryStatus === "MATCHED" && (
            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
              ✓ VERIFIED
            </span>
          )}
          {res.summaryStatus === "MISMATCH" && (
            <span className="px-2 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-bold">
              ⚠ CHECK NEEDED
            </span>
          )}
          {res.summaryStatus === "OVERLAP_ONLY" && (
            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold">
              ⚠ ERP OVERLAP
            </span>
          )}
          {res.summaryStatus === "NO_ERP_FILES" && (
            <span className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 text-[10px] font-medium">
              No ERP Files
            </span>
          )}
          {res.summaryStatus === "PDF_ERROR" && (
            <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-800 text-[10px] font-bold">
              PDF Error
            </span>
          )}
        </td>

        <td className="px-2.5 py-2 text-center whitespace-nowrap">
          <div className="inline-flex items-center gap-1.5">
            {hasDetails && (
              <button
                type="button"
                onClick={onToggleExpand}
                className="px-2 py-0.5 rounded border border-gray-300 bg-white hover:bg-gray-100 text-gray-800 text-[10px] font-medium inline-flex items-center gap-0.5 cursor-pointer"
              >
                {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                <span>Details</span>
              </button>
            )}
            <button
              type="button"
              onClick={onReverify}
              disabled={loading}
              title={`Re-verify ${res.gameId}`}
              className="p-1 rounded border border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-700 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
            </button>
            <a
              href={res.reportUrl}
              target="_blank"
              rel="noreferrer"
              title="Open DLB PDF Report"
              className="px-1.5 py-0.5 rounded border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-700 text-[10px] font-medium inline-flex items-center gap-0.5"
            >
              <span>PDF</span>
              <ExternalLink className="w-2.5 h-2.5" />
            </a>
          </div>
        </td>
      </tr>

      {isExpanded && hasDetails && (
        <tr className="bg-slate-50/90">
          <td colSpan={7} className="p-3 space-y-2">
            {res.pdfError && (
              <div className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
                PDF Parse Note: {res.pdfError}
              </div>
            )}
            {res.stockErrors.length > 0 && (
              <div className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
                DLB Stock Errors: {res.stockErrors.join(" | ")}
              </div>
            )}
            <DiscrepancyTable
              title="Return File vs DLB Unsold\Returns Mismatches (High Penalty Risk)"
              tone="red"
              items={res.returnDiscrepancies}
            />
            <DiscrepancyTable
              title="Sales File vs DLB Agent Sales Mismatches"
              tone="orange"
              items={res.salesDiscrepancies}
            />
            <DiscrepancyTable
              title="Duplicate / Overlapping Agent Ranges Inside Sales Excel"
              tone="amber"
              items={res.erpOverlapWarnings}
            />
          </td>
        </tr>
      )}
    </>
  );
}
