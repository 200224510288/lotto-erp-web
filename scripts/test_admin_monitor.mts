import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  buildAdminMonitorSnapshot,
  getColomboNowInfo,
  hashEndpoint,
} from "../app/lib/adminPushService";

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq > 0 && !process.env[t.slice(0, eq).trim()]) {
      process.env[t.slice(0, eq).trim()] = t.slice(eq + 1).trim();
    }
  }
}

async function run() {
  loadEnvLocal();

  console.log("1. Testing Colombo time & endpoint hashing...");
  const col = getColomboNowInfo();
  assert.match(col.dateIso, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(col.timeLabel, /^\d{2}:\d{2} (AM|PM)$/);
  assert.equal(hashEndpoint("https://example.com/push/123"), hashEndpoint("https://example.com/push/123"));
  assert.notEqual(hashEndpoint("https://a"), hashEndpoint("https://b"));

  console.log("2. Testing VAPID env presence...");
  assert.ok(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, "Missing NEXT_PUBLIC_VAPID_PUBLIC_KEY");
  assert.ok(process.env.VAPID_PRIVATE_KEY, "Missing VAPID_PRIVATE_KEY");

  console.log("3. Testing live buildAdminMonitorSnapshot('2026-12-16')...");
  const snap = await buildAdminMonitorSnapshot("2026-12-16");
  assert.equal(snap.date, "2026-12-16");
  assert.equal(snap.totalGames, 9);
  assert.equal(snap.confirmedCount, 9);
  assert.equal(snap.allConfirmed, true);
  assert.equal(snap.allSalesEntered, true);
  assert.equal(snap.totalRemainingQty, 0);

  for (const g of snap.games) {
    assert.ok(g.confirmedTime, `Expected confirmedTime for ${g.gameId}`);
    assert.equal(g.hasSalesFile, true, `Expected sales file for ${g.gameId}`);
    assert.equal(g.hasReturnFile, true, `Expected return file for ${g.gameId}`);
    console.log(
      `  ✓ ${g.gameId}: Status=${g.dlbStatus} @ ${g.confirmedTime} | Left=${g.remainingAvailableQty} | Sales=${g.sold}`
    );
  }
  console.log("All Admin Monitor tests passed!");
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
