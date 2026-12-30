import { defaultTransport, processEmailQueue } from "../src/lib/email";
import { syncRates } from "../src/lib/rates";
import { deleteExpiredLimits } from "../src/lib/limits";

const send = await defaultTransport();
let lastSync = 0, lastClean = 0;
console.log("Worker running");
for (;;) {
  try {
    // Two requests per sync: every 15 minutes is 192 a day, within the free plan's 1,000.
    if (process.env.EXCHANGERATES_KEY && Date.now() - lastSync > Number(process.env.RATE_SYNC_MINUTES || 15) * 60_000) {
      lastSync = Date.now();
      await syncRates().catch((e) => console.error("Rate sync failed:", e.message));
    }
    if (Date.now() - lastClean > 10 * 60_000) {
      lastClean = Date.now();
      await deleteExpiredLimits();
    }
    if (await processEmailQueue(send)) continue;
  } catch (e) { console.error(e); }
  await new Promise((r) => setTimeout(r, 5000));
}
