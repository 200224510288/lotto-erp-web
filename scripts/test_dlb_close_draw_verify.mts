import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { fetchDlbCloseDrawVerificationData } from "../app/lib/dlbDistributorVerify";
import {
  parseErpReturnSheetRows,
  parseErpSalesSheetRows,
  reconcileGameAgainstDlbReport,
  type DlbGameReportData,
} from "../app/lib/dlbReconciliation";

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq > 0) process.env[t.slice(0, eq).trim()] = t.slice(eq + 1).trim();
  }
}

async function run() {
  console.log("1. Testing ERP sheet parsing & ticket-by-ticket reconciliation...");
  const master = "030520";
  const aliases = { "030999": "030481" };

  // Test leading-zero 8-digit Excel number (51500476) vs 9-digit DLB PDF ("051500476") + # gap marker
  const salesRows = parseErpSalesSheetRows(
    [
      ["NAME", "", "FROM", "TO", "QTY"],
      ["30999", "GILMON", 51500476, 51500480, 5],
      ["#", "", 51500483], // gap 51500481..51500482 -> master 030520
      ["30340", "SUJEEWA", 51500483, 51500485, 3],
    ],
    master,
    aliases
  );
  assert.equal(salesRows.length, 3);
  assert.equal(salesRows[0].agentCode, "030481"); // alias applied
  assert.equal(salesRows[1].agentCode, "030520"); // # gap assigned to master
  assert.equal(salesRows[1].start, 51500481);
  assert.equal(salesRows[1].end, 51500482);

  const returnRows = parseErpReturnSheetRows(
    [
      ["AGENT CODE", "FROM", "TO", "QTY"],
      ["30999", "051500478", "051500478", "1"],
    ],
    master,
    aliases
  );
  assert.equal(returnRows.length, 1);
  assert.equal(returnRows[0].start, 51500478);

  const mockDlbGame: DlbGameReportData = {
    gameId: "SBS",
    gameDescription: "SUPER BALL (SATURDAY)",
    ordered: 10,
    sold: 9,
    unsold: 1,
    status: "Confirmed",
    confirmedUser: "silva@030409",
    confirmedTime: "19/12/2026 03:00:00 PM",
    stockErrors: [],
    reportUrl: "https://online.dlb.lk/ReportGenerator/DistributorStock/SBS;2026-12-19",
    pdfParsedOk: true,
    pageCount: 1,
    unsoldRanges: [
      { start: 51500478, end: 51500478, startText: "051500478", endText: "051500478", qty: 1 },
    ],
    salesRanges: [
      { rawAgentCode: "030481", agentName: "GILMON", start: 51500476, end: 51500477, startText: "051500476", endText: "051500477", qty: 2 },
      { rawAgentCode: "030481", agentName: "GILMON", start: 51500479, end: 51500480, startText: "051500479", endText: "051500480", qty: 2 },
      { rawAgentCode: "030520", agentName: "OSMAN", start: 51500481, end: 51500482, startText: "051500481", endText: "051500482", qty: 2 },
      { rawAgentCode: "030340", agentName: "SUJEEWA", start: 51500483, end: 51500485, startText: "051500483", endText: "051500485", qty: 3 },
    ],
    pdfUnsoldTotal: 1,
    pdfSalesTotal: 9,
  };

  const matched = reconcileGameAgainstDlbReport({
    dlbGame: mockDlbGame,
    salesRows,
    returnRows,
    hasSalesFile: true,
    hasReturnFile: true,
    masterCode: master,
    aliases,
  });
  assert.equal(matched.summaryStatus, "MATCHED");
  assert.equal(matched.returnDiscrepancies.length, 0);
  assert.equal(matched.salesDiscrepancies.length, 0);

  // Test simulated 1-digit wrong return barcode (051500479 entered in Return Excel instead of 051500478)
  const wrongReturnRows = parseErpReturnSheetRows(
    [["30999", "051500479", "051500479", "1"]],
    master,
    aliases
  );
  const mismatched = reconcileGameAgainstDlbReport({
    dlbGame: mockDlbGame,
    salesRows,
    returnRows: wrongReturnRows,
    hasSalesFile: true,
    hasReturnFile: true,
    masterCode: master,
    aliases,
  });
  assert.equal(mismatched.summaryStatus, "MISMATCH");
  assert.equal(mismatched.returnDiscrepancies.length, 2);
  assert.equal(mismatched.returnDiscrepancies[0].startText, "051500478");
  assert.equal(mismatched.returnDiscrepancies[0].category, "RETURN_EXTRA_ON_DLB");
  assert.equal(mismatched.returnDiscrepancies[1].startText, "051500479");
  assert.equal(mismatched.returnDiscrepancies[1].category, "RETURN_MISSING_ON_DLB");

  console.log("2. Testing live fetchDlbCloseDrawVerificationData('2026-12-16') across all 9 games...");
  loadEnvLocal();
  const liveGames = await fetchDlbCloseDrawVerificationData("2026-12-16");
  assert.equal(liveGames.length, 9, `Expected 9 games for 2026-12-16, got ${liveGames.length}`);
  for (const g of liveGames) {
    assert.equal(g.pdfParsedOk, true, `PDF failed for ${g.gameId}: ${g.pdfError}`);
    assert.equal(g.pdfUnsoldTotal, g.unsold, `${g.gameId} Unsold total mismatch: pdf=${g.pdfUnsoldTotal} vs api=${g.unsold}`);
    assert.equal(g.pdfSalesTotal, g.sold, `${g.gameId} Sold total mismatch: pdf=${g.pdfSalesTotal} vs api=${g.sold}`);
    console.log(
      `  ✓ ${g.gameId}: Ordered=${g.ordered}, Sold=${g.pdfSalesTotal}/${g.sold}, Unsold=${g.pdfUnsoldTotal}/${g.unsold} (${g.pageCount} pages)`
    );
  }
  console.log("All DLB Close-Draw verification tests passed!");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
