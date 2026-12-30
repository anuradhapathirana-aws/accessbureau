import { syncRates } from "../src/lib/rates";
import { pool } from "../src/lib/db";
await syncRates(); console.log("Rates updated"); await pool().end();
