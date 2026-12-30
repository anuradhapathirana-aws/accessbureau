import { defaultTransport, processEmailQueue } from "../src/lib/email";
import { syncRates } from "../src/lib/rates";

const send = await defaultTransport();
let lastSync = 0;
console.log("Worker running");
for (;;) {
  try {
    // Hourly; check your APILayer plan's monthly limit and raise RATE_SYNC_MINUTES if needed.
    if (process.env.APILAYER_KEY && Date.now() - lastSync > Number(process.env.RATE_SYNC_MINUTES || 60) * 60_000) {
      lastSync = Date.now();
      await syncRates().catch((e) => console.error("Rate sync failed:", e.message));
    }
    if (await processEmailQueue(send)) continue;
  } catch (e) { console.error(e); }
  await new Promise((r) => setTimeout(r, 5000));
}
