
import dotenv from "dotenv";
import { resolve } from "node:path";
import { seedSuperAdmin } from "../src/server/auth/service";

dotenv.config({
  path: resolve(process.cwd(), ".env"),
});

async function main() {
  const email = process.env.SUPER_ADMIN_EMAIL;
  const password = process.env.SUPER_ADMIN_PASSWORD;

  if (!email || !password) {
    throw new Error("Admin credentials missing from .env");
  }

  if (password.length < 12) {
    throw new Error("Password must be at least 12 characters.");
  }

  const admin = await seedSuperAdmin(email, password, true);

  console.log("Super Admin password reset successfully.");
  console.log(`Email: ${admin.email}`);
  console.log(`Role: ${admin.role}`);
}

main().catch((error) => {
  console.error("Admin reset failed:", error.message);
  process.exit(1);
});
