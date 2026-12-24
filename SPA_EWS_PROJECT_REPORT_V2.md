# SPA-EWS: Project Status & Roadmap
**Student Performance Analytics & Early Warning System**

---

## 🌟 Project Vision
**SPA-EWS** is an advanced academic intelligence platform designed to revolutionize student success tracking. By integrating **Machine Learning (XGBoost)** and **Generative AI (Llama-3.3 via Groq)**, the system predicts student risk levels and provides actionable mentoring insights in real-time.

---

## ✅ Completed Milestones

### 🏗️ 1. Foundation & Infrastructure
- **Authentication System:** Secure JWT-based login for Admin, Faculty, and Students using `spa-ews.edu.in` domain.
- **Database Architecture:** Multi-tenant design supporting 6+ departments (CE, ENTC, IT, AIDS, ECE, FY) using PostgreSQL (Prisma) and MongoDB (Chat).
- **Environment Setup:** Unified development environment with Node.js backend, React frontend, and Python ML service.

### 📊 2. Enterprise-Scale Data Seeding (v4)
- **Faculty Data:** Completed seeding for **178 faculty members** with realistic designations and administrative roles.
- **Student Data:** Successfully seeded **1000+ student profiles** across multiple semesters and divisions.
- **Academic Mapping:** Full course catalog, offerings, and enrollments mapping for all departments.
- **System Configs:** Intelligent default thresholds for attendance (75%) and performance (60%).

### 🤖 3. Core ML Intelligence (EWS v4)
- **XGBoost Classifier:** Trained and deployed a 3-class risk model (**SAFE / WARNING / CRITICAL**).
- **AI-Powered Insights:** Integrated **Groq (Llama-3.3-70B)** to generate natural language mentoring advice for at-risk students.
- **Flask API:** Dedicated Python microservice running on port 5001 for high-performance predictions.

### 💻 4. Frontend Ecosystem
- **Portal Implementation:** 32 comprehensive UI pages developed using React + Vite + TypeScript.
- **Dashboards:** Dedicated portals for **Students** (Progress tracking), **Faculty** (Mentoring tools), and **Admins** (Institutional oversight).
- **Architecture:** Professional component-based UI using Tailwind CSS and Lucide Icons.

---

## 🔄 Current Progress & Remaining Tasks

### 📋 Phase 4: AMCAT Pipeline (In Progress)
- [x] **PDF Upload UI:** Completed student document upload interface.
- [x] **Backend Infrastructure:** API endpoint for multipart/form-data handling.
- [/] **Regex Extraction Engine:** Implementing logical extraction for various AMCAT score formats (Logical, Quant, Verbal, Domain).
- [ ] **Manual Entry Fallback:** Backup form for cases where PDF parsing fails.

### 🛠️ Phase 5: Deep Integration (Remaining)
- [ ] **Live Chart Connectivity:** Mapping frontend Recharts to real backend analytics.
- [ ] **Chat Logic Completion:** Finalizing MongoDB-backed student-faculty communication.
- [ ] **Notification Engine:** Auto-triggering alerts for students moving into the 'CRITICAL' zone.

### 🔐 Phase 6: Multi-Dept Scoped Access (Remaining)
- [ ] **Role Scoping:** Implementing strict data isolation for Departmental Admins.
- [ ] **Department Selector:** Super Admin view for global institutional monitoring.

---

## 🚀 Future Roadmap

| Phase | Focus | Deliverable |
|-------|-------|-------------|
| **Phase 7** | **Polish & QA** | 100% bug-free experience across all devices. |
| **Phase 8** | **Deployment** | Production-ready Supabase + Vercel + Flask deployment. |
| **Phase 9** | **Mobile App** | PWA/Mobile wrappers for instant faculty updates. |

---

> [!TIP]
> **Next Immediate Goal:** Complete the Regex Parser for AMCAT PDFs to allow students to see their predictive risk scores based on aptitude data.

**Project Status:** 🟢 **On Track**  
**Version:** 2.0 (Enterprise AI V4 Pipeline)  
**Last Sync:** April 22, 2026
