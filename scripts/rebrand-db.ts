/**
 * Scanora — one-off database rebrand (Menuly → Scanora)
 * Run with: npx tsx scripts/rebrand-db.ts          (dry run, only reports)
 *           npx tsx scripts/rebrand-db.ts --apply  (renames the demo restaurant)
 *
 * Only the demo restaurant (slug "menuly-official") is changed automatically.
 * Every other row that still mentions "menuly" is reported so you can decide.
 */

import dotenv from "dotenv";
import { resolve } from "node:path";
import { PrismaClient } from "@prisma/client";

dotenv.config({ path: resolve(process.cwd(), ".env"), override: false });

const OLD_DEMO_SLUG = "menuly-official";
const NEW_DEMO_SLUG = "scanora-official";
const apply = process.argv.includes("--apply");

function rebrandText(s: string): string {
  return s.replace(/MENULY/g, "SCANORA").replace(/Menuly/g, "Scanora").replace(/menuly/gi, "scanora");
}

async function main() {
  const prisma = new PrismaClient();
  try {
    console.log(`Mode: ${apply ? "APPLY" : "DRY RUN (pass --apply to write)"}\n`);

    // 1. Demo restaurant
    const demo = await prisma.restaurant.findUnique({ where: { slug: OLD_DEMO_SLUG } });
    const clash = await prisma.restaurant.findUnique({ where: { slug: NEW_DEMO_SLUG } });
    if (!demo) {
      console.log(`[demo] No restaurant with slug "${OLD_DEMO_SLUG}"${clash ? ` ("${NEW_DEMO_SLUG}" already exists)` : ""}.`);
    } else if (clash) {
      console.log(`[demo] Both "${OLD_DEMO_SLUG}" and "${NEW_DEMO_SLUG}" exist; skipping, resolve manually.`);
    } else {
      const data = {
        slug: NEW_DEMO_SLUG,
        name: rebrandText(demo.name),
        ...(demo.description ? { description: rebrandText(demo.description) } : {}),
      };
      console.log(`[demo] "${demo.name}" (${OLD_DEMO_SLUG}) -> "${data.name}" (${NEW_DEMO_SLUG})`);
      if (apply) {
        await prisma.restaurant.update({ where: { id: demo.id }, data });
        console.log("[demo] Updated.");
      }
    }

    // 2. Report-only: anything else still mentioning menuly
    const restaurants = await prisma.restaurant.findMany({
      where: {
        OR: [
          { name: { contains: "menuly", mode: "insensitive" } },
          { slug: { contains: "menuly", mode: "insensitive" } },
          { description: { contains: "menuly", mode: "insensitive" } },
        ],
      },
      select: { slug: true, name: true },
    });
    const users = await prisma.user.findMany({
      where: { email: { contains: "menuly", mode: "insensitive" } },
      select: { email: true, role: true },
    });
    const settings = await prisma.platformSetting.findMany({ select: { key: true, value: true } });
    const settingHits = settings.filter((s) => /menuly/i.test(JSON.stringify(s.value)) || /menuly/i.test(s.key));

    console.log("\n[report] Rows still mentioning menuly:");
    for (const r of restaurants) console.log(`  restaurant  ${r.slug}  "${r.name}"`);
    for (const u of users) console.log(`  user        ${u.email} (${u.role})`);
    for (const s of settingHits) console.log(`  setting     ${s.key}`);
    if (!restaurants.length && !users.length && !settingHits.length) console.log("  none");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
