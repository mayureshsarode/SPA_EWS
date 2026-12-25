# SPA-EWS setup guide for developers

Tested on Windows 11 with Node 22 and Python 3.13.

> **Warning:** the seed scripts erase data. They refuse to run unless `DATABASE_URL` points to a database on your own computer.

## 1. Install

```powershell
npm install
npm install --prefix backend
npm install --prefix frontend
python -m venv ml_service/venv
ml_service/venv/Scripts/python -m pip install -r ml_service/requirements.txt
```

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

PostgreSQL on your own computer is used without SSL; any other address uses SSL. For a plain MongoDB on your computer, add `?tls=false` to `MONGO_URI`.

No PostgreSQL installed? `npm run db` starts a private one on port 5433 and prints its address.

Create the tables from the migrations. Run these inside `backend`:

```powershell
npx prisma generate
npx prisma migrate deploy
```

Then fill it with test data, in this order:

```powershell
npx tsx prisma/seed-01-setup.ts
npx tsx prisma/seed-02-faculty.ts
npx tsx prisma/seed-03-courses.ts
npx tsx prisma/seed-04-students.ts se1
npx tsx prisma/seed-05-enrollments.ts se
npx tsx prisma/seed-06-assignments.ts
```

These seeds create past semesters only. Screens for the current semester stay empty until current enrolments are added. On a database whose name ends in `_test`, `npm run test:api` adds them.

## 4. Run

From the project folder:

```powershell
npm run dev
```

Use `npm run dev:local` to also start the private PostgreSQL. To show the site through a tunnel, set `ALLOWED_HOST` to the tunnel's host name first.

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
| API tests, with the backend running on a local database named `…_test` | `backend` | `npm run test:api` |
| Frontend types | `frontend` | `npm run typecheck` |
| Frontend build | `frontend` | `npm run build` |
| ML tests | `ml_service` | `venv/Scripts/python -m pytest` |

GitHub runs all of these for every push (`.github/workflows/checks.yml`). After changing `schema.prisma`, create a migration with `npx prisma migrate dev`, or the checks fail.

## 6. Common problems

| Problem | Cause |
|---|---|
| Missing table or column | New migrations have not been applied; run `npx prisma migrate deploy` |
| Dashboards differ from marks edited directly in the database | Run `npm run db:rebuild-records` in `backend` |
| "Too many wrong attempts" | The account is locked for 15 minutes |
| "…have a CIE total without per-test marks" when saving | Protection against losing marks. Enter that student's per-test marks in the database first |
| AI insight says a key is required | `GROQ_API_KEY` is not set |
