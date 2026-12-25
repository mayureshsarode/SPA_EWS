-- A hidden department disappears from every list, count and report, and its people cannot sign in.
-- Nothing is deleted.
ALTER TABLE "Department" ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true;
