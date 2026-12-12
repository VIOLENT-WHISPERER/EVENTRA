import { execSync } from "node:child_process";

function run(cmd) {
  console.log(`> ${cmd}`);
  execSync(cmd, { stdio: "inherit" });
}

async function seedIfEmpty() {
  // Dynamically import after `prisma generate` completes on fresh cloud builds
  const { PrismaClient } = await import("@prisma/client");
  const prisma = new PrismaClient();
  try {
    const count = await prisma.user.count();
    if (count === 0) {
      console.log("Database is empty — running initial seed...");
      run("npx tsx prisma/seed.ts");
    } else {
      console.log(`Database already has ${count} user(s) — skipping seed.`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

async function main() {
  const dbUrl = process.env.DATABASE_URL || "";
  const isPostgres =
    dbUrl.startsWith("postgres://") || dbUrl.startsWith("postgresql://");

  if (isPostgres) {
    console.log("Detected PostgreSQL DATABASE_URL — preparing Vercel production build...");
    run("npx prisma generate --schema=prisma/schema.postgres.prisma");
    run("npx prisma db push --schema=prisma/schema.postgres.prisma --skip-generate");
    await seedIfEmpty();
  } else {
    console.log("Using default SQLite Prisma schema...");
    run("npx prisma generate");
  }

  run("npx next build");
}

main().catch((err) => {
  console.error("Vercel build script failed:", err);
  process.exit(1);
});
