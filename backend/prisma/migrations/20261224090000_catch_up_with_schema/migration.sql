-- Brings a database created from the first two migrations up to the schema the app already used.
-- These changes were first made with "prisma db push", so each step is skipped when it is already there.

-- DropIndex
DROP INDEX IF EXISTS "Course_courseCode_key";

-- AlterTable
ALTER TABLE "Department" ADD COLUMN IF NOT EXISTS "divisions" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "StudentProfile" ADD COLUMN IF NOT EXISTS "academicYear" TEXT NOT NULL DEFAULT '2025-26',
ADD COLUMN IF NOT EXISTS "mlInsight" TEXT,
ADD COLUMN IF NOT EXISTS "mlRiskLevel" TEXT,
ADD COLUMN IF NOT EXISTS "mlRiskScore" DOUBLE PRECISION,
ADD COLUMN IF NOT EXISTS "mlUpdatedAt" TIMESTAMP(3);

-- The default above only fills rows that existed before the column
ALTER TABLE "StudentProfile" ALTER COLUMN "academicYear" DROP DEFAULT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "notificationPrefs" JSONB;

-- CreateTable
CREATE TABLE IF NOT EXISTS "Batch" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "division" TEXT NOT NULL,
    "departmentCode" TEXT NOT NULL,
    "semester" INTEGER NOT NULL,
    "capacity" INTEGER NOT NULL DEFAULT 20,
    "mentorId" TEXT,

    CONSTRAINT "Batch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CIEAssessment" (
    "id" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "cieNumber" INTEGER NOT NULL,
    "maxMarks" DOUBLE PRECISION NOT NULL DEFAULT 50,
    "marksObtained" DOUBLE PRECISION,
    "dateConducted" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CIEAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Batch_departmentCode_semester_division_name_key" ON "Batch"("departmentCode", "semester", "division", "name");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "CIEAssessment_enrollmentId_cieNumber_key" ON "CIEAssessment"("enrollmentId", "cieNumber");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Course_departmentId_courseCode_key" ON "Course"("departmentId", "courseCode");

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Batch_mentorId_fkey') THEN
    ALTER TABLE "Batch" ADD CONSTRAINT "Batch_mentorId_fkey" FOREIGN KEY ("mentorId") REFERENCES "FacultyProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CIEAssessment_enrollmentId_fkey') THEN
    ALTER TABLE "CIEAssessment" ADD CONSTRAINT "CIEAssessment_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "CourseEnrollment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
