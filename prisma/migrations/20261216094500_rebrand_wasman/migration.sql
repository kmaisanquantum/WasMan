-- Carry the WasMan rebrand into platform settings that were saved before the rename.
UPDATE "PlatformSetting"
SET "value" = jsonb_set("value", '{platformName}', '"WasMan"'),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "key" = 'platform'
  AND "value"->>'platformName' = 'SentriX';

UPDATE "PlatformSetting"
SET "value" = jsonb_set("value", '{supportEmail}', '"wokman@dspng.tech"'),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "key" = 'platform'
  AND "value"->>'supportEmail' = 'support@sentrix.local';
