
/**
 * Scanora — Secure Super Admin Seed Script
 * Run with: npm run seed:admin
 */

import dotenv from "dotenv";
import { resolve } from "node:path";
import { seedSuperAdmin } from "../src/server/auth/service";

// Load environment variables from project root
dotenv.config({
  path: resolve(process.cwd(), ".env"),
  override: false,
});

async function main() {
  const email = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SUPER_ADMIN_PASSWORD;

  if (!email || !password) {
    throw new Error(
      "SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD must be configured in .env"
    );
  }

  if (password.length < 12) {
    throw new Error("Password must contain at least 12 characters.");
  }

  console.log("==================================================");
  console.log("Scanora Super Admin Provisioning");
  console.log("==================================================");
  console.log(`Target Email: ${email}`);

  const admin = await seedSuperAdmin(email, password);

  console.log("Super Admin Account Ready:");
  console.log(`ID: ${admin.id}`);
  console.log(`Email: ${admin.email}`);
  console.log(`Role: ${admin.role}`);
  console.log("==================================================");
}

main().catch((error) => {
  console.error("Failed to seed Super Admin:", error.message);
  process.exit(1);
});
