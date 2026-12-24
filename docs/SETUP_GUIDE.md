# SPA-EWS setup guide for developers

Tested on Windows 11 with Node 22 and Python 3.13.

> **Warning:** `npm run db:seed` and the `seed-01-setup.ts` script erase the database named in `DATABASE_URL`. Never run them while it points to the shared Supabase database.

## 1. Install

```powershell
npm install
npm install --prefix backend
npm install --prefix frontend
python -m venv ml_service/venv
ml_service/venv/Scripts/python -m pip install flask==3.1.3 flask-cors==6.0.2 xgboost==3.2.0 scikit-learn==1.8.0 pandas==3.0.2 groq==1.2.0 python-dotenv==1.2.2 pytest==9.1.1
```

The Python versions are the ones in use now; there is no `requirements.txt` yet.

## 2. Settings

Create `backend/.env`. Never commit it.

| Name | Needed | Purpose |
|---|---|---|
| `DATABASE_URL` | Yes | PostgreSQL connection |
| `MONGO_URI` | For chat | MongoDB connection |
| `JWT_SECRET` | Yes | Long random text that signs logins. The server will not start in production without it |
| `PORT` | No | Backend port; use 5000 |
| `ML_SERVICE_URL` | No | Defaults to `http://localhost:5001` |
| `GROQ_API_KEY` | For AI text and AMCAT upload | Groq key |

`ml_service/.env` may hold `GROQ_API_KEY`. The ML service also reads `ML_HOST` (default `127.0.0.1`) and `FLASK_DEBUG` (`1` turns debugging on; use only on your own machine).

## 3. Database

The backend always connects to PostgreSQL with SSL and to MongoDB with TLS, so a plain local server is refused until SSL is enabled on it.

The migrations are incomplete, so create the tables of an **empty local database** from the schema. Run these inside `backend`:

```powershell
npx prisma generate
npx prisma db push
```

Then fill it with test data, in this order:

```powershell
npx tsx prisma/seed-01-setup.ts
npx tsx prisma/seed-02-faculty.ts
npx tsx prisma/seed-03-courses.ts
npx tsx prisma/seed-04-students.ts
npx tsx prisma/seed-05-enrollments.ts
npx tsx prisma/seed-06-assignments.ts
```

These seeds create past semesters only. Screens for the current semester stay empty until current enrolments are added; for this review they were added by hand to the test database.

## 4. Run

From the project folder:

```powershell
npm run dev
```

| Service | Address |
|---|---|
| Website | http://localhost:5173 |
| Backend health | http://localhost:5000/api/health |
| ML health | http://localhost:5001/health |

Start MongoDB before the backend. If the first connection fails, chat stays unavailable until the backend restarts.

## 5. Check your changes

| Check | Folder | Command |
|---|---|---|
| Backend types | `backend` | `npx tsc --noEmit` |
| Backend unit tests | `backend` | `npm test` |
| Frontend build | `frontend` | `npm run build` |
| ML tests | `ml_service` | `venv/Scripts/python -m pytest` |

Name new backend tests without `.test.ts` for now, because `.gitignore` excludes that ending.

## 6. Common problems

| Problem | Cause |
|---|---|
| "The server does not support SSL connections" | Local PostgreSQL has SSL turned off |
| Missing table `Batch` or `CIEAssessment` | The database was built from migrations; use `db push` on a local database |
| "…have a CIE total without per-test marks" when saving | Protection against losing marks. Enter that student's per-test marks in the database first |
| AI insight says a key is required | `GROQ_API_KEY` is not set |
