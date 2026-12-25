-- 1. Fixed choices instead of free text. Fails, changing nothing, if a row holds another value.
CREATE TYPE "LeaveType" AS ENUM ('DL', 'EXEMPTION');
CREATE TYPE "FollowUpAction" AS ENUM ('COUNSELLING_SESSION', 'PHONE_CALL', 'WARNING_LETTER_SENT', 'MENTORING_MEETING', 'REMEDIAL_CLASS', 'OTHER');
CREATE TYPE "NotificationType" AS ENUM ('info', 'success', 'warning', 'critical');
ALTER TABLE "LeaveRequest" ALTER COLUMN "leaveType" TYPE "LeaveType" USING "leaveType"::"LeaveType";
ALTER TABLE "FollowUp" ALTER COLUMN "action" TYPE "FollowUpAction" USING "action"::"FollowUpAction";
ALTER TABLE "Notification" ALTER COLUMN "type" TYPE "NotificationType" USING "type"::"NotificationType";

-- 2. Refuse impossible marks
ALTER TABLE "CIEAssessment" ADD CONSTRAINT "CIEAssessment_marks_check" CHECK ("maxMarks" > 0 AND "marksObtained" >= 0 AND "marksObtained" <= "maxMarks");
ALTER TABLE "CourseEnrollment" ADD CONSTRAINT "CourseEnrollment_cieMarks_check" CHECK ("cieMarks" >= 0 AND "cieMarks" <= 150);

-- 3. The academic year of every class.
-- Until now students admitted in different years shared one class. Each year becomes a class of its own.
CREATE TEMP TABLE enrollment_year AS
SELECT e.id AS "enrollmentId", e."offeringId", y.first_year || '-' || lpad(((y.first_year + 1) % 100)::text, 2, '0') AS year
FROM "CourseEnrollment" e
JOIN "CourseOffering" o ON o.id = e."offeringId"
JOIN "StudentProfile" s ON s.id = e."studentId"
CROSS JOIN LATERAL (
  SELECT CASE WHEN s."academicYear" ~ '^\d{4}-\d{2}$'
    -- Diploma (DSE) students join in the second year
    THEN left(s."academicYear", 4)::int + (o.semester - 1) / 2 - CASE WHEN s."admissionType" = 'DSE' AND o.semester > 2 THEN 1 ELSE 0 END
    -- The academic year starts in July
    ELSE extract(year FROM now() - interval '6 months')::int
  END AS first_year
) y;

-- The newest year keeps the existing class
CREATE TEMP TABLE class_year AS
SELECT "offeringId", year,
  CASE WHEN row_number() OVER (PARTITION BY "offeringId" ORDER BY year DESC) = 1 THEN "offeringId" ELSE gen_random_uuid()::text END AS "newId"
FROM (SELECT DISTINCT "offeringId", year FROM enrollment_year) d;

ALTER TABLE "CourseOffering" ADD COLUMN "academicYear" TEXT;
UPDATE "CourseOffering" o SET "academicYear" = c.year FROM class_year c WHERE c."newId" = o.id;
-- Classes without students belong to the newest year in use
UPDATE "CourseOffering" SET "academicYear" = COALESCE(
  (SELECT max(year) FROM class_year),
  extract(year FROM now() - interval '6 months')::int || '-' || to_char(now() + interval '6 months', 'YY')
) WHERE "academicYear" IS NULL;
ALTER TABLE "CourseOffering" ALTER COLUMN "academicYear" SET NOT NULL;

INSERT INTO "CourseOffering" (id, "courseId", "facultyId", "academicYear", semester, "divisionTarget", "lecturesConducted")
SELECT c."newId", o."courseId", o."facultyId", c.year, o.semester, o."divisionTarget", o."lecturesConducted"
FROM class_year c JOIN "CourseOffering" o ON o.id = c."offeringId" WHERE c."newId" <> c."offeringId";

-- Lectures saved with a date are copied to the other year's class, each with its own students
CREATE TEMP TABLE lecture_copy AS
SELECT l.id AS "lectureId", c."newId" AS "offeringId", gen_random_uuid()::text AS "newLectureId"
FROM "Lecture" l JOIN class_year c ON c."offeringId" = l."offeringId" AND c."newId" <> c."offeringId";
INSERT INTO "Lecture" (id, "offeringId", date, "createdAt")
SELECT k."newLectureId", k."offeringId", l.date, l."createdAt" FROM lecture_copy k JOIN "Lecture" l ON l.id = k."lectureId";
UPDATE "LectureAttendance" a SET "lectureId" = k."newLectureId"
FROM enrollment_year y, class_year c, lecture_copy k
WHERE a."enrollmentId" = y."enrollmentId" AND c."offeringId" = y."offeringId" AND c.year = y.year
  AND k."lectureId" = a."lectureId" AND k."offeringId" = c."newId";

UPDATE "CourseEnrollment" e SET "offeringId" = c."newId"
FROM enrollment_year y JOIN class_year c ON c."offeringId" = y."offeringId" AND c.year = y.year
WHERE e.id = y."enrollmentId" AND c."newId" <> c."offeringId";

DROP TABLE lecture_copy, class_year, enrollment_year;

-- 4. One saved result per student and semester
CREATE TABLE "SemesterRecord" (
    "studentId" TEXT NOT NULL,
    "academicYear" TEXT NOT NULL,
    "semester" INTEGER NOT NULL,
    "isCurrent" BOOLEAN NOT NULL,
    "attendance" INTEGER NOT NULL,
    "marks" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SemesterRecord_pkey" PRIMARY KEY ("studentId","academicYear","semester")
);
ALTER TABLE "SemesterRecord" ADD CONSTRAINT "SemesterRecord_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Recalculates the records of the given students. The rules are those of summarizeStudent() in
-- src/lib/risk.ts, and tests/api.js checks that both give the same result.
CREATE FUNCTION refresh_semester_records(student_ids TEXT[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  -- Locked in a fixed order: teachers of the same class often save at the same moment
  PERFORM 1 FROM "StudentProfile" WHERE id = ANY(student_ids) ORDER BY id FOR NO KEY UPDATE;
  DELETE FROM "SemesterRecord" WHERE "studentId" = ANY(student_ids);
  WITH subject AS (
    SELECT e."studentId", s."currentSemester", o.semester, o."academicYear",
      o.semester = s."currentSemester" AS is_current,
      CASE
        WHEN o."lecturesConducted" <= 0 THEN NULL
        WHEN o."lecturesConducted" - e."dutyLeavesGranted" - e."exemptedLectures" <= 0 THEN 100
        ELSE LEAST(100, floor(e."lecturesAttended" * 100::float8 / (o."lecturesConducted" - e."dutyLeavesGranted" - e."exemptedLectures") + 0.5))
      END AS attendance,
      CASE
        WHEN t.tests > 0 THEN floor(t.obtained * 100 / (t.tests * 50) + 0.5)
        ELSE floor(NULLIF(e."cieMarks", 0) * 100 / 150 + 0.5)
      END AS marks
    FROM "CourseEnrollment" e
    JOIN "StudentProfile" s ON s.id = e."studentId"
    JOIN "CourseOffering" o ON o.id = e."offeringId"
    LEFT JOIN LATERAL (
      SELECT count(*) AS tests, sum(c."marksObtained") AS obtained
      FROM "CIEAssessment" c WHERE c."enrollmentId" = e.id AND c."marksObtained" IS NOT NULL
    ) t ON true
    WHERE e."studentId" = ANY(student_ids)
  )
  INSERT INTO "SemesterRecord" ("studentId", "academicYear", semester, "isCurrent", attendance, marks)
  SELECT "studentId", max("academicYear"), semester, is_current,
    COALESCE(floor(avg(attendance) + 0.5), 100), floor(avg(marks) + 0.5)
  FROM subject
  GROUP BY "studentId", semester, is_current, CASE WHEN NOT is_current THEN "academicYear" END
  UNION ALL
  -- No class in the current semester yet: all earlier ones count until there is one
  SELECT "studentId", max("academicYear"), "currentSemester", true,
    COALESCE(floor(avg(attendance) + 0.5), 100), floor(avg(marks) + 0.5)
  FROM subject
  GROUP BY "studentId", "currentSemester" HAVING NOT bool_or(is_current);
END $$;

SELECT refresh_semester_records(ARRAY(SELECT id FROM "StudentProfile"));

-- 5. Indexes for the lookups every page makes
CREATE INDEX "User_departmentId_role_idx" ON "User"("departmentId", "role");
CREATE INDEX "StudentProfile_mentorId_idx" ON "StudentProfile"("mentorId");
CREATE INDEX "StudentProfile_currentSemester_division_idx" ON "StudentProfile"("currentSemester", "division");
CREATE INDEX "CourseOffering_facultyId_academicYear_idx" ON "CourseOffering"("facultyId", "academicYear");
CREATE INDEX "CourseOffering_courseId_idx" ON "CourseOffering"("courseId");
CREATE INDEX "CourseEnrollment_offeringId_idx" ON "CourseEnrollment"("offeringId");
CREATE INDEX "LeaveRequest_studentId_idx" ON "LeaveRequest"("studentId");
CREATE INDEX "LeaveRequest_requesterId_idx" ON "LeaveRequest"("requesterId");
CREATE INDEX "LeaveRequest_status_createdAt_idx" ON "LeaveRequest"("status", "createdAt");
CREATE INDEX "ExternalAssessment_studentId_idx" ON "ExternalAssessment"("studentId");
CREATE INDEX "LMSEngagement_studentId_idx" ON "LMSEngagement"("studentId");
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");
CREATE INDEX "AuditLog_entityType_entityId_idx" ON "AuditLog"("entityType", "entityId");
