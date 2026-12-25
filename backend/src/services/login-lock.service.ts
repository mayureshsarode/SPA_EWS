import { createHash } from "crypto";
import prisma from "../config/prisma";
import { httpError } from "../lib/http-error";

const MAX_FAILURES = 5;

const hash = (account: string) => createHash("sha256").update(account).digest("hex");

/**
 * Counts an attempt, or refuses it while the account is locked. The fifth wrong one within
 * 15 minutes locks the account for 15 minutes. Call it before checking the password, so that
 * parallel guesses cannot pass the limit, and clearAttempts() once the password was right.
 * Unknown emails lock too, so nothing is revealed.
 */
export async function countAttempt(account: string) {
  const key = hash(account);
  const counted = await prisma.$executeRaw`
    INSERT INTO "LoginFailure" AS f (key, count, until) VALUES (${key}, 1, now() + interval '15 minutes')
    ON CONFLICT (key) DO UPDATE
      SET count = CASE WHEN f.until <= now() THEN 1 ELSE f.count + 1 END, until = now() + interval '15 minutes'
      WHERE f.until <= now() OR f.count < ${MAX_FAILURES}::int`;
  if (counted > 0) return;
  const entry = await prisma.loginFailure.findUnique({ where: { key } });
  const minutes = Math.max(1, Math.ceil(((entry?.until.getTime() ?? 0) - Date.now()) / 60000));
  throw httpError(429, `Too many wrong attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`);
}

/** Forgets the wrong attempts of this account, and old ones of all accounts. */
export async function clearAttempts(account: string) {
  await prisma.loginFailure.deleteMany({ where: { OR: [{ key: hash(account) }, { until: { lt: new Date() } }] } });
}
