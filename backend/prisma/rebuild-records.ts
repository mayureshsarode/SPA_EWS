/**
 * Recalculates every student's saved semester record from the marks and attendance.
 * Run "npm run db:rebuild-records" after changing marks directly in the database; the app itself
 * keeps the records up to date.
 */
import prisma, { pool } from "../src/config/prisma";

async function main() {
  await prisma.$executeRaw`SELECT refresh_semester_records(ARRAY(SELECT id FROM "StudentProfile"))`;
  console.log(`✅ ${await prisma.semesterRecord.count()} semester records are up to date.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
