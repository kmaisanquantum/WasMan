-- Admin Integration Management: platform-level provider enable/disable switch.
-- Additive only: adds a non-destructive column with a safe default so existing rows
-- and existing functionality are preserved.
ALTER TABLE "Integration" ADD COLUMN "enabled" BOOLEAN NOT NULL DEFAULT true;
