# SPA-EWS architecture

## System overview

```mermaid
flowchart LR
  U[Browser] --> F["Frontend<br/>React + Vite :5173"]
  F -->|"/api"| B["Backend<br/>Express + TypeScript :5000"]
  B -->|Prisma| P[("PostgreSQL<br/>academic data")]
  B -->|Mongoose| M[("MongoDB<br/>chat messages")]
  B -->|"POST /predict"| L["ML service<br/>Flask + XGBoost :5001"]
  B -->|AMCAT report text| G["Groq (outside service)"]
  L -->|student name and marks| G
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
  A["Attendance % and CIE<br/>(total of 150, converted to 100)"] --> R{Written rule}
  R -->|"attendance under 60 or CIE under 40"| C[Critical]
  R -->|"attendance under 75 or CIE under 60"| W[Warning]
  R -->|otherwise| S[Safe]
  A --> X[XGBoost model]
  X -->|"lower than the rule"| O["Replaced by the<br/>backend's scoring formula"]
  X -->|any other result| K[Saved as the ML level]
  O --> K
```

The rule is the official level. It lives in `backend/src/lib/risk.ts`, uses the current semester, and follows the limits on the admin page (75 and 60 by default; critical starts 15 points lower for attendance and 20 lower for marks). The ML level can be higher than the rule but never lower.

Lectures missed on duty leave or exemption are removed from the lecture count.

Predictions are saved on the student and reused until marks, attendance, an assessment, the semester or the limits change.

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
  CourseEnrollment ||--o{ CIEAssessment : "up to 3 tests"
  StudentProfile ||--o{ ExternalAssessment : "AMCAT results"
  StudentProfile ||--o| AcademicHistory : has
  StudentProfile ||--o{ LMSEngagement : has
  StudentProfile ||--o{ LeaveRequest : "is for"
```

`SystemConfig` stands alone and holds settings such as thresholds. Chat messages are in MongoDB.

Points to remember:

- `CourseEnrollment.cieMarks` is the **sum of three tests, out of 150**. Use `normalizeCie()` before comparing it with a limit.
- `CourseOffering.divisionTarget` can be one division, a comma-separated list, or `ALL`.
- Attendance is stored only as counts, so past lectures cannot be listed or corrected.

## API areas

| Path | Allowed roles | Purpose |
|---|---|---|
| `/api/auth` | Everyone | Sign in, sign out, password, OTP |
| `/api/students` | Student | Own dashboard, faculty and assessments |
| `/api/faculty` | Faculty, admin, super admin | Dashboard, alerts, student profiles, exports |
| `/api/attendance`, `/api/marks` | Faculty, own courses only | Attendance and CIE marks |
| `/api/leaves` | Faculty, admin, super admin | Requests; only an HOD or admin can approve |
| `/api/admin` | Admin, super admin | Users, courses, departments, assignments, batches, ML run |
| `/api/config` | Any signed-in user to read | Thresholds |
| `/api/chat` | Any signed-in user | Messages |

Every tested route is listed in [the API test results](API_TEST_RESULTS.md).
