# Rules for Gemini and Antigravity

Read `AGENTS.md` in this folder before any work and follow all of it. The most important rules:

1. **Demo accounts stay exactly as they are.** Never change the email, password, role, department or status of an account in `docs/DEMO_ACCOUNTS.md`, and never delete or recreate one. If a login fails, do not reset the password. Find the cause and tell the owner.
2. **Only read from the cloud database** (`DATABASE_URL` in `backend/.env`). No seed scripts, tests, resets or data changes on it.
3. **After any change to login, users, roles, seed scripts or the database,** run `npm run test:accounts` in `backend`. The work is not finished while it fails.
