# Rules for every AI agent in this project

These rules apply to all AI tools. Only the project owner can allow an exception, in chat, for one named change.

## 1. Demo accounts stay exactly as they are

The accounts in `docs/DEMO_ACCOUNTS.md` are used for all testing.

- Never change their email, password, role, department or HOD setting.
- Never deactivate, delete or recreate them.
- Never change the demo password in the seed scripts or on the login page.
- Never edit `docs/DEMO_ACCOUNTS.md` to match something you changed.
- If a login fails, do not reset the password. Find the cause in the code, then tell the owner.
- To test password change, deactivation or deletion, create a new temporary user on a local database.

After any change to login, users, roles, seed scripts or the database, run this in `backend`:

    npm run test:accounts

The work is not finished while this check fails.

## 2. The cloud database is not a test database

`DATABASE_URL` in `backend/.env` points to the shared cloud database.

- Only read from it. Do not run seed scripts, automated tests, or insert, update or delete statements on it.
- Do not run `prisma db push`, `prisma migrate reset` or `prisma migrate dev` on it.
- Do not bypass `backend/prisma/guard.js` or set `ALLOW_SEED_ON`.
- Apply a migration only when the owner asks for it, after a backup.

## 3. Secrets

- Never print, copy or commit values from `.env` files.
- This repository is public. Never commit real student data.
