import { setupDatabase } from "../src/lib/seed";
import { pool } from "../src/lib/db";
await setupDatabase({
  adminEmail: process.env.ADMIN_EMAIL, adminPassword: process.env.ADMIN_PASSWORD,
  demo: process.argv.includes("--demo"),
});
console.log("Database ready.");
await pool().end();
