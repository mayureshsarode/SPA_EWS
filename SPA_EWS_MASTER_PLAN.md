# SPA-EWS Master Implementation Plan (Detailed)

This comprehensive plan has been expanded to explicitly cover **every single question, bug, and feature request** you raised in your system assessment. It structures the work into logical phases so that dependencies (like allocations and ML pipelines) are built before the UI tries to display them.

---

## Phase 1: Critical UI Bug Fixes & Stability
*Addressing the immediate crashes and broken links you discovered.*

### 1.1 Faculty Dashboard & Profiles
* **View Profile Crash:** Fix the infinite loading issue on `faculty-student-profile.tsx` (caused by missing data rendering).
* **Class Coordinator Crash:** Fix the "Unexpected application error" in `faculty-cc.tsx`.
* **My Courses Blueprint:** Fix the issue where the template is visible but no student data is shown.

### 1.2 Reports & Exports
* **Quick Exports Authentication:** Fix the "Not authenticated" 401 error across Faculty and Admin reports by ensuring the JWT token is attached to the download request.
* **Export Defaulters:** Ensure the defaulters calculation logic aligns with the EWS thresholds.

### 1.3 Notifications & Messages UI
* **Mark as Read Bug:** Fix the issue across Student and Faculty where "Mark as Read" clears notifications temporarily but they reappear on refresh. Ensure it updates the MongoDB backend properly.
* **View All Notifications / View Student:** Fix broken navigation links inside the notification dropdowns.
* **Messages UI Wiring:** The backend chat service works, but the frontend "void" needs to be wired properly so users can actually see and send messages.

---

## Phase 2: Assignments & Batch Allocation Engines
*Fixing the "Why am I seeing all 240 students?" issue and building the missing Admin tools.*

### 2.1 The Batch Allocation UI (Admin)
* **Mentor Assignments:** Build a batch-allocation engine. Admins can select a Batch/Division and assign a Mentor to multiple students at once.
* **Class Coordinator Assignments:** Build a UI to assign coordinators. It will fetch divisions based on departments (Sem 1,2 for FY; Sem 3-8 for Core Depts) to prevent duplicate allocations.
* **Course Allocations:** Build a UI to allocate students to specific Course Offerings and Faculty, replacing the dummy script that dumped 240 students into every class.

### 2.2 Data Filtering (Faculty & Admin)
* **Faculty Dashboard Filtering:** Update the backend so Faculty only see students *actually* enrolled in their specific courses, not the whole batch.
* **Attendance & CIE Filtering:** Ensure these pages only load the allocated students.
* **Notifications Filtering:** Limit notifications so Faculty/Mentors only receive alerts for their specific mentees or students.

---

## Phase 3: Settings, CRUD Operations & Form Functionality
*Making the read-only forms functional.*

### 3.1 Settings Pages
* **Profile Settings:** Make Name changes read-only (view template only).
* **Notifications Preferences:** Wire up the "Save Preferences" button to update the user's DB config.
* **Security:** Make the "Change Password" functionality actually hash and update the password in the database.

### 3.2 Admin Management & Department Admins
* **User Management:** Develop full CRUD (Edit, Delete) operations for Users, not just Add.
* **Department-Wise Admin Roles:** Build out the UI flows so that Department Admins (e.g., `HOD_CS`) can only manage users, courses, and allocations for their specific department, while `SUPER_ADMIN` has global access. (The backend API already partially supports this, we need to wire the UI and role-based routing).
* **Department Management:** Implement the "Remove Department" feature with a double-confirmation prompt.
* **Course Management:** Ensure the Course CRUD is fully functional and ties into the allocation engine built in Phase 2.

### 3.3 Attendance & CIE Submission
* **Functional Submissions:** Ensure that when a faculty member submits CIE marks or Attendance on the UI, it actually updates the `CourseEnrollment` record in the database. *(Note: Uploading via CSV will be slated for future work, we will focus on manual UI submission first).*

---

## Phase 4: AI/ML Infrastructure & Data Pipelines
*Connecting the Python ML Service and replacing the dummy AI.*

### 4.1 Environment Setup & Schema
* **Concurrent Startup:** Update `package.json` to run the Python Flask service alongside the Node backend (`npm run dev`).
* **Database Schema:** Add a `RiskAssessment` model to cache the ML `riskScore`, `riskLevel`, and LLM `insight`.

### 4.2 ML Feature Mapping
* **System-wide ML Compatibility:** Build a Node.js mapping function that converts a student's dynamic courses into the 18 specific features (e.g., `OS_Attendance`, `DBMS_CIE`) the XGBoost model expects. This guarantees the model works for all departments.

### 4.3 AMCAT Pipeline
* **PDF Upload Integration:** Build the "Assessments" upload pipeline. Parse uploaded PDFs to extract Logical, Quant, Verbal, and Domain scores, saving them to the DB so the ML model has real data to process (replacing the hardcoded 2-second dummy wait).

### 4.4 Batch Prediction Engine
* **Automated Scoring:** Create a background job that pulls all students, runs them through the Python ML API `/predict`, and saves the Risk Scores and Groq LLM insights to the database.

---

## Phase 5: UI Integration of ML Data (Analytics Dashboards)
*Replacing all hardcoded arrays with real, dynamic AI data.*

### 5.1 Student & Mentor Dashboards
* **Student Dashboard:** Remove hardcoded recommendations. Display the custom LLM-generated insight.
* **Mentor Dashboard:** Create the Mentor view! Mentors will see a list of their allocated mentees, their individual ML risk scores, and overall batch analysis.

### 5.2 Admin Leadership Board
* **Remove Hardcoded Data:** Remove the fake EWS Heatmap and hardcoded Week-on-Week trend.
* **Work In Progress:** Display a "Work In Progress" banner for the weekly trend while pulling the actual Risk Distribution (which is already functional) from the newly generated ML scores.
* **Recent Activity:** Wire up the Admin dashboard "Recent Activity" feed to pull from the existing `AuditLog` database table.

---

## 📋 Deferred / Out of Scope (For Now)
* **Approvals Inbox (DL Exemptions):** Digitalizing these approvals will be done later.
* **Department-Wise Thresholds:** As decided, we will rely on system-wide thresholds to avoid complex DB schema alterations for now.
* **CSV Uploads for Attendance/Marks:** Will be developed as an enhancement later.
