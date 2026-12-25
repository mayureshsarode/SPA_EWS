# SPA-EWS architecture

## System overview

```mermaid
flowchart LR
  U[Browser] --> F["Frontend<br/>React + Vite :5173"]
  F -->|"/api"| B["Backend<br/>Express + TypeScript :5000"]
  B -->|Prisma| P[("PostgreSQL<br/>academic data")]
  B -->|Mongoose| M[("MongoDB<br/>chat messages")]
  B -->|"POST /predict"| L["ML service<br/>Flask + XGBoost :5001"]
  B -->|AMCAT report text, name and PRN removed| G["Groq (outside service)"]
  L -->|marks, without the student's name| G
```

| Part | Main technology | Folder |
|---|---|---|
| Frontend | React 18, Vite 6, Tailwind 4, Recharts | `frontend/src/app` |
| Backend | Node, Express 5, TypeScript, Prisma 7 | `backend/src` |
| ML service | Python, Flask, XGBoost, scikit-learn | `ml_service` |
| Browser tests | Selenium | `selenium-tests` |

Backend requests pass through `routes` → `middleware` (login and role) → `controllers` → `services` → database. Shared helpers are in `backend/src/lib`.

## Risk calculation

```mermaid
flowchart TD
  A["Attendance % and CIE<br/>(only the tests entered so far, converted to 100)"] --> R{Written rule}
  R -->|"attendance under 60 or CIE under 40"| C[Critical]
  R -->|"attendance under 75 or CIE under 60"| W[Warning]
  R -->|otherwise| S[Safe]
  A --> X[XGBoost model]
  X -->|"lower than the rule"| O["Replaced by the<br/>backend's scoring formula"]
  X -->|any other result| K[Saved as the ML level]
  O --> K
```

The rule is the official level. It lives in `backend/src/lib/risk.ts`, uses the current semester, and follows the limits on the admin page (75 and 60 by default; critical starts 15 points lower for attendance and 20 lower for marks). The ML level can be higher than the rule but never lower.

CIE counts only the tests entered so far, so tests not yet held do not lower a student. A student who was absent for a test must be given 0; a blank means "not entered".

Lectures missed on duty leave or exemption are removed from the lecture count. Approving a leave request applies this automatically to the approved dates.

Predictions are saved on the student and reused until marks, attendance, an assessment, the semester or the limits change.

## Saved semester records

Adding up every mark and lecture for each dashboard was slow, so the result is saved: `SemesterRecord` holds one row per student and semester with the attendance % and CIE %. Marks and attendance remain the source.

- Every save of marks, attendance, leave, enrolment or semester calls `refreshStudents()` in the same transaction. New code that changes any of these must call it too.
- The risk level is not saved. It is worked out from the record and the current limits, so a changed limit applies at once.
- The calculation is the database function `refresh_semester_records`, written to match `summarizeStudent()` in `lib/risk.ts`. Change both together; the API test compares them.
- After changing marks directly in the database, run `npm run db:rebuild-records`.

## Main data model

```mermaid
erDiagram
  Department ||--o{ User : has
  Department ||--o{ Course : offers
  User ||--o| StudentProfile : "is a"
  User ||--o| FacultyProfile : "is a"
  User ||--o{ AuditLog : creates
  FacultyProfile ||--o{ StudentProfile : mentors
  FacultyProfile ||--o{ CourseOffering : teaches
  FacultyProfile ||--o{ DivisionCoordinator : coordinates
  FacultyProfile ||--o{ Batch : mentors
  FacultyProfile ||--o{ LeaveRequest : "requests and reviews"
  Course ||--o{ CourseOffering : "runs as"
  CourseOffering ||--o{ CourseEnrollment : has
  StudentProfile ||--o{ CourseEnrollment : takes
  StudentProfile ||--o{ SemesterRecord : "result per semester"
  CourseEnrollment ||--o{ CIEAssessment : "up to 3 tests"
  CourseOffering ||--o{ Lecture : has
  Lecture ||--o{ LectureAttendance : records
  CourseEnrollment ||--o{ LectureAttendance : has
  StudentProfile ||--o{ FollowUp : receives
  User ||--o{ Notification : gets
  User ||--o{ Report : generates
  StudentProfile ||--o{ ExternalAssessment : "AMCAT results"
  StudentProfile ||--o| AcademicHistory : has
  StudentProfile ||--o{ LMSEngagement : has
  StudentProfile ||--o{ LeaveRequest : "is for"
```

`SystemConfig` stands alone and holds settings such as thresholds. Chat messages are in MongoDB.

Points to remember:

- `CourseEnrollment.cieMarks` is the **sum of three tests, out of 150**. Use `cieScore()` in `lib/risk.ts`, which looks at the separate tests, before comparing it with a limit.
- The database itself refuses test marks below 0 or above the maximum, and a total above 150.
- `CourseOffering` is one class in one `academicYear`, so students of different years never share a class. Teachers see only the classes running now; earlier ones stay stored.
- `CourseOffering.divisionTarget` can be one division, a comma-separated list, or `ALL`.
- Each lecture is saved with its date and every student's status. The counts on `CourseEnrollment` are kept alongside for speed and also include lectures from before this was added.
- CIE marks can be imported from a CSV file with the columns PRN and CIE 1, CIE 2 or CIE 3. The file is checked first, and one wrong row stops the whole import.
- A saved lecture can be corrected by its teacher for 7 days, and by the department's HOD at any time. The totals follow in the same transaction, and the change is recorded in the audit log.

## API areas

| Path | Allowed roles | Purpose |
|---|---|---|
| `/api/auth` | Everyone | Sign in, sign out, password, OTP |
| `/api/students` | Student | Own dashboard, faculty and assessments |
| `/api/faculty` | Faculty, admin, super admin | Dashboard, alerts, student profiles, follow-ups, exports |
| `/api/attendance`, `/api/marks` | Faculty, own courses only | Attendance and CIE marks |
| `/api/leaves` | Faculty, admin, super admin | Requests; only an HOD or admin can approve |
| `/api/admin` | Admin, super admin | Users, courses, departments, assignments, batches, reports, ML run |
| `/api/config` | Any signed-in user to read | Thresholds |
| `/api/chat` | Any signed-in user, allowed contacts only | Messages |
| `/api/notifications`, `/api/search` | Any signed-in user | Own notifications; search limited to what the user may see |

A student's full profile opens only for their mentor, class coordinator, own teachers, the HOD of their department and admins. The rule is in `backend/src/services/access.service.ts`.

Five wrong passwords lock an account for 15 minutes. The count is stored in `LoginFailure` under a hash of the email, so it survives a restart.

The charts on a student's page (attendance by week, marks by test) are shown only to that student's mentor. PDF reports follow the same access rules as the pages, and never contain the mentor's notes.

A deactivated account cannot sign in and disappears from lists, totals and reports, while its records stay. Only a super admin can delete an account permanently, and the audit log then shows its actions under "Deleted user". Open sessions of a deactivated account end within a minute.

Department admins manage only their own department. College-wide settings, new departments, permanent deletion and history cleanup need a super admin. The cleanup deletes entries older than 180 days, and only after a copy with the same number of entries was downloaded.

The main rules are tested by `backend/tests/api.js`, which runs on GitHub for every push.
