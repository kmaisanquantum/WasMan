-- Additive data cleanup: the long "Scoped per deployment" suffix is replaced by the
-- short "Planned" badge in the UI. Keep the stored description clean as well.
UPDATE "Integration"
SET "description" = replace("description", ' Scoped per deployment.', '')
WHERE "description" LIKE '%Scoped per deployment.%';

-- No Phase 1 integration can be available yet.
UPDATE "Integration" SET "available" = false;
