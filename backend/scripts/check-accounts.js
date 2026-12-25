// Checks that every account in docs/DEMO_ACCOUNTS.md still exists, is active, and has its role and password.
// Only reads from the database.
require("dotenv/config");
const fs = require("fs");
const path = require("path");
const bcrypt = require("bcrypt");
const { Client } = require("pg");

const ROLES = { Admin: ["ADMIN", "SUPER_ADMIN"], Faculty: ["FACULTY"], Student: ["STUDENT"] };

const text = fs.readFileSync(path.join(__dirname, "../../docs/DEMO_ACCOUNTS.md"), "utf8");
const password = text.match(/Password for every account: `(.+?)`/)?.[1];
const accounts = [...text.matchAll(/^\| (Admin|Faculty|Student) \| (\S+@\S+) \| (.+?) \|\r?$/gm)]
  .map(([, tab, email, who]) => ({ tab, email, who }));

function problem({ tab, who }, user, passwordOk) {
  if (!user) return "account is missing";
  if (user.deactivatedAt) return "account is deactivated";
  if (!ROLES[tab].includes(user.role)) return `role is now ${user.role}`;
  if (who === "Super admin" && user.role !== "SUPER_ADMIN") return `role is now ${user.role}`;
  if (who.startsWith("Department admin") && user.role !== "ADMIN") return `role is now ${user.role}`;
  if (who.startsWith("HOD") !== (user.adminRole != null && user.adminRole !== "NONE")) return "HOD setting has changed";
  if (!passwordOk) return "password has changed";
  return null;
}

async function main() {
  if (!password || accounts.length === 0) throw new Error("docs/DEMO_ACCOUNTS.md could not be read");
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "");
  const db = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: local ? undefined : { rejectUnauthorized: false },
  });
  await db.connect();
  try {
    await db.query("BEGIN READ ONLY");
    const { rows } = await db.query(
      `SELECT u.email, u.role, u."passwordHash", u."deactivatedAt", f."adminRole"
       FROM "User" u LEFT JOIN "FacultyProfile" f ON f."userId" = u.id WHERE u.email = ANY($1)`,
      [accounts.map((a) => a.email)]
    );
    let failed = 0;
    for (const account of accounts) {
      const user = rows.find((r) => r.email === account.email);
      const error = problem(account, user, !!user && (await bcrypt.compare(password, user.passwordHash)));
      if (error) failed++;
      console.log(`${error ? "FAIL" : "ok  "} ${account.email} (${account.who})${error ? `: ${error}` : ""}`);
    }
    console.log(failed ? `${failed} of ${accounts.length} demo accounts have changed` : `All ${accounts.length} demo accounts are intact`);
    process.exitCode = failed ? 1 : 0;
  } finally {
    await db.end();
  }
}

main().catch((error) => {
  console.error("Check could not run:", error.message);
  process.exitCode = 1;
});
