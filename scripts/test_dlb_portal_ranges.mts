import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  computeRecommendedTrim,
  fetchDlbPortalStocks,
  normalizeDlbDateToIso,
  transformRawDrawStocks,
} from "../app/lib/dlbPortalRanges";
import {
  blocksMatchRanges,
  detectTrimFromBarcode,
  detectTrimFromErpRows,
  findMatchingDlbDraw,
  findMatchingDlbGameStock,
  hasEmptyBlocks,
} from "../app/lib/dlbRangeMatching";
import { toNumber, trimBarcodeNumber } from "../app/lib/erpTransformer";

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!process.env[key]) process.env[key] = val;
  }
}

async function run() {
  console.log("1. Testing date normalization & trim calculation...");
  assert.equal(normalizeDlbDateToIso("19/12/2026"), "2026-12-19");
  assert.equal(normalizeDlbDateToIso("5/1/2026"), "2026-01-05");
  assert.equal(normalizeDlbDateToIso("invalid"), "");

  assert.equal(computeRecommendedTrim("17", "171500576"), 2);
  assert.equal(computeRecommendedTrim("47", "470900001"), 2);
  assert.equal(computeRecommendedTrim("05", "051500476"), 1);
  assert.equal(computeRecommendedTrim("09", "090901876"), 1);
  assert.equal(computeRecommendedTrim("0", "01500476"), 1);
  assert.equal(computeRecommendedTrim("5", "51500476"), 1);

  assert.equal(detectTrimFromBarcode("051500476")?.trim, 1);
  assert.equal(detectTrimFromBarcode("51500476")?.trim, 1);
  assert.equal(detectTrimFromBarcode("470900001")?.trim, 2);
  assert.equal(detectTrimFromBarcode("118350326")?.trim, 2);
  assert.equal(detectTrimFromBarcode("30520"), null);
  assert.equal(
    detectTrimFromErpRows([["NAME", "FROM", "TO"], ["30520", "051500476", "051501650"]])?.trim,
    1
  );
  assert.equal(
    detectTrimFromErpRows([["NAME", "FROM", "TO"], ["30520", "470900001", "470902850"]])?.trim,
    2
  );

  // Verify erpTransformer compatibility for both 9-digit and leading-zero series
  const asaTrimmed = trimBarcodeNumber(toNumber("171500576")!, computeRecommendedTrim("17", "171500576"));
  const sbsTrimmed = trimBarcodeNumber(toNumber("051500476")!, computeRecommendedTrim("05", "051500476"));
  assert.equal(asaTrimmed, 1500576);
  assert.equal(sbsTrimmed, 1500476);

  console.log("2. Testing raw transform & matching helpers...");
  const games = transformRawDrawStocks([
    {
      GameCode: "asa",
      Description: "ASA",
      Stocks: [
        {
          DrawDate: "19/12/2026",
          Series: "17",
          Description: "ADA KOT-SAT",
          UnitPrize: 325,
          Qty: 1500,
          AvailableQty: 1500,
          AvailableRanges: [{ StartNo: "171500576", EndNo: "171502075", Qty: 1500 }],
        },
      ],
    },
  ]);

  const game = findMatchingDlbGameStock(games, "ASA");
  assert.ok(game);
  const { exactMatch, allDraws } = findMatchingDlbDraw(game, "2026-12-19");
  assert.ok(exactMatch);
  assert.equal(allDraws.length, 1);
  assert.equal(exactMatch.recommendedTrim, 2);

  assert.equal(hasEmptyBlocks([{ from: "", to: "" }]), true);
  assert.equal(hasEmptyBlocks([{ from: "171500576", to: "" }]), false);
  assert.equal(
    blocksMatchRanges([{ from: "171500576", to: "171502075" }], exactMatch.availableRanges),
    true
  );
  assert.equal(
    blocksMatchRanges([{ from: "171500576", to: "171502000" }], exactMatch.availableRanges),
    false
  );

  console.log("3. Testing live fetchDlbPortalStocks() via online.dlb.lk...");
  loadEnvLocal();
  const live = await fetchDlbPortalStocks({ forceRefresh: true });
  assert.ok(live.locId.length > 0);
  assert.ok(live.games.length > 0, "Expected at least 1 game from online.dlb.lk");

  const liveAsa = findMatchingDlbGameStock(live.games, "ASA");
  assert.ok(liveAsa, "Expected ASA game in live DrawStocks");
  assert.ok(liveAsa.stocks.length >= 1, "Expected at least 1 ASA draw");
  console.log(
    `Live fetch OK: Loc=${live.locId}, Games=${live.games.length}, ASA Draw=${liveAsa.stocks[0].drawDate}, Ranges=${JSON.stringify(liveAsa.stocks[0].availableRanges)}`
  );

  // Verify short-term cache hit returns same fetchedAt
  const cached = await fetchDlbPortalStocks({ forceRefresh: false });
  assert.equal(cached.fetchedAt, live.fetchedAt);
  console.log("All DLB portal range tests passed!");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
