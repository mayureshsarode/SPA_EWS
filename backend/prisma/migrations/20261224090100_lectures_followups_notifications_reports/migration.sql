-- CreateEnum
CREATE TYPE "LectureStatus" AS ENUM ('PRESENT', 'ABSENT', 'DL', 'EXEMPT');

-- CreateEnum
CREATE TYPE "FollowUpOutcome" AS ENUM ('PENDING', 'IMPROVED', 'NO_CHANGE', 'WORSE');

-- AlterTable
ALTER TABLE "LeaveRequest" ADD COLUMN     "dateFrom" DATE,
ADD COLUMN     "dateTo" DATE;

-- CreateTable
CREATE TABLE "Lecture" (
    "id" TEXT NOT NULL,
    "offeringId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Lecture_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LectureAttendance" (
    "lectureId" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "status" "LectureStatus" NOT NULL,

    CONSTRAINT "LectureAttendance_pkey" PRIMARY KEY ("lectureId","enrollmentId")
);

-- CreateTable
CREATE TABLE "FollowUp" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "createdById" TEXT,
    "action" TEXT NOT NULL,
    "notes" TEXT NOT NULL,
    "reviewDate" DATE,
    "reminded" BOOLEAN NOT NULL DEFAULT false,
    "attendanceBefore" INTEGER NOT NULL,
    "marksBefore" INTEGER,
    "statusBefore" TEXT NOT NULL,
    "outcome" "FollowUpOutcome" NOT NULL DEFAULT 'PENDING',
    "outcomeNotes" TEXT,
    "attendanceAfter" INTEGER,
    "marksAfter" INTEGER,
    "statusAfter" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FollowUp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "link" TEXT,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Report" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "departmentId" TEXT,
    "content" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Report_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Lecture_offeringId_date_idx" ON "Lecture"("offeringId", "date");

-- CreateIndex
CREATE INDEX "LectureAttendance_enrollmentId_idx" ON "LectureAttendance"("enrollmentId");

-- CreateIndex
CREATE INDEX "FollowUp_studentId_idx" ON "FollowUp"("studentId");

-- CreateIndex
CREATE INDEX "FollowUp_createdById_outcome_idx" ON "FollowUp"("createdById", "outcome");

-- CreateIndex
CREATE INDEX "Notification_userId_createdAt_idx" ON "Notification"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "Lecture" ADD CONSTRAINT "Lecture_offeringId_fkey" FOREIGN KEY ("offeringId") REFERENCES "CourseOffering"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LectureAttendance" ADD CONSTRAINT "LectureAttendance_lectureId_fkey" FOREIGN KEY ("lectureId") REFERENCES "Lecture"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LectureAttendance" ADD CONSTRAINT "LectureAttendance_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "CourseEnrollment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
