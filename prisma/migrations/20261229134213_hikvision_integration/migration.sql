-- CreateEnum
CREATE TYPE "IntegrationProviderState" AS ENUM ('AVAILABLE', 'PLANNED');

-- CreateEnum
CREATE TYPE "ConnectionMethod" AS ENUM ('ISAPI', 'ONVIF', 'OPENAPI', 'SDK', 'DEMO');

-- CreateEnum
CREATE TYPE "DeviceCategory" AS ENUM ('IP_CAMERA', 'NVR', 'DVR', 'ACCESS_CONTROL');

-- CreateEnum
CREATE TYPE "DeviceStatus" AS ENUM ('UNKNOWN', 'ONLINE', 'WARNING', 'OFFLINE', 'DISABLED');

-- CreateEnum
CREATE TYPE "DeviceChannelStatus" AS ENUM ('UNKNOWN', 'ONLINE', 'OFFLINE');

-- CreateEnum
CREATE TYPE "HealthStatus" AS ENUM ('HEALTHY', 'WARNING', 'OFFLINE', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "SecurityEventCategory" AS ENUM ('MOTION', 'VIDEO_LOSS', 'TAMPERING', 'INTRUSION', 'LINE_CROSSING', 'FIELD_DETECTION', 'ACCESS_CONTROL', 'SYSTEM', 'OTHER');

-- CreateEnum
CREATE TYPE "SecurityEventSeverity" AS ENUM ('INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "SecurityEventStatus" AS ENUM ('NEW', 'ACKNOWLEDGED', 'RESOLVED', 'DISMISSED');

-- AlterTable
ALTER TABLE "AuditLog" ADD COLUMN     "deviceId" TEXT;

-- AlterTable
ALTER TABLE "Integration" ADD COLUMN     "capabilities" JSONB,
ADD COLUMN     "implemented" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "state" "IntegrationProviderState" NOT NULL DEFAULT 'PLANNED';

-- AlterTable
ALTER TABLE "IntegrationConfiguration" ADD COLUMN     "enabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "encryptedSettings" TEXT,
ADD COLUMN     "keyVersion" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "Device" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "integrationId" TEXT NOT NULL,
    "siteId" TEXT,
    "name" TEXT NOT NULL,
    "manufacturer" TEXT NOT NULL DEFAULT 'Hikvision',
    "model" TEXT,
    "host" TEXT NOT NULL,
    "port" INTEGER NOT NULL,
    "connectionMethod" "ConnectionMethod" NOT NULL,
    "category" "DeviceCategory" NOT NULL,
    "description" TEXT,
    "status" "DeviceStatus" NOT NULL DEFAULT 'UNKNOWN',
    "statusMessage" TEXT,
    "firmwareVersion" TEXT,
    "serialNumber" TEXT,
    "hardwareType" TEXT,
    "channelCount" INTEGER NOT NULL DEFAULT 0,
    "ptzSupported" BOOLEAN NOT NULL DEFAULT false,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "pollingIntervalSeconds" INTEGER NOT NULL DEFAULT 300,
    "timeoutMs" INTEGER NOT NULL DEFAULT 8000,
    "maxRetries" INTEGER NOT NULL DEFAULT 1,
    "useTls" BOOLEAN NOT NULL DEFAULT true,
    "verifyTls" BOOLEAN NOT NULL DEFAULT true,
    "eventTokenHash" TEXT,
    "lastSeenAt" TIMESTAMP(3),
    "lastSyncedAt" TIMESTAMP(3),
    "lastHealthCheckAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Device_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceCredential" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "ciphertext" TEXT NOT NULL,
    "iv" TEXT NOT NULL,
    "authTag" TEXT NOT NULL,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeviceCredential_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceChannel" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "channelId" INTEGER NOT NULL,
    "streamId" TEXT,
    "name" TEXT NOT NULL,
    "source" TEXT,
    "status" "DeviceChannelStatus" NOT NULL DEFAULT 'UNKNOWN',
    "resolution" TEXT,
    "ptzSupported" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeviceChannel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceGroup" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeviceGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceGroupMember" (
    "groupId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,

    CONSTRAINT "DeviceGroupMember_pkey" PRIMARY KEY ("groupId","deviceId")
);

-- CreateTable
CREATE TABLE "DeviceHealthRecord" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "status" "HealthStatus" NOT NULL,
    "latencyMs" INTEGER,
    "message" TEXT,
    "channelCount" INTEGER,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeviceHealthRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SecurityEvent" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "channelId" TEXT,
    "siteId" TEXT,
    "category" "SecurityEventCategory" NOT NULL,
    "eventType" TEXT NOT NULL,
    "severity" "SecurityEventSeverity" NOT NULL DEFAULT 'MEDIUM',
    "status" "SecurityEventStatus" NOT NULL DEFAULT 'NEW',
    "title" TEXT NOT NULL,
    "description" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "externalEventId" TEXT,
    "raw" JSONB,
    "operatorNote" TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    "acknowledgedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SecurityEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventAcknowledgement" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventAcknowledgement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Device_eventTokenHash_key" ON "Device"("eventTokenHash");

-- CreateIndex
CREATE INDEX "Device_companyId_status_idx" ON "Device"("companyId", "status");

-- CreateIndex
CREATE INDEX "Device_companyId_integrationId_idx" ON "Device"("companyId", "integrationId");

-- CreateIndex
CREATE INDEX "Device_companyId_lastSeenAt_idx" ON "Device"("companyId", "lastSeenAt");

-- CreateIndex
CREATE INDEX "Device_siteId_idx" ON "Device"("siteId");

-- CreateIndex
CREATE UNIQUE INDEX "DeviceCredential_deviceId_key" ON "DeviceCredential"("deviceId");

-- CreateIndex
CREATE INDEX "DeviceCredential_companyId_idx" ON "DeviceCredential"("companyId");

-- CreateIndex
CREATE INDEX "DeviceChannel_companyId_status_idx" ON "DeviceChannel"("companyId", "status");

-- CreateIndex
CREATE INDEX "DeviceChannel_deviceId_idx" ON "DeviceChannel"("deviceId");

-- CreateIndex
CREATE UNIQUE INDEX "DeviceChannel_deviceId_channelId_key" ON "DeviceChannel"("deviceId", "channelId");

-- CreateIndex
CREATE INDEX "DeviceGroup_companyId_idx" ON "DeviceGroup"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "DeviceGroup_companyId_name_key" ON "DeviceGroup"("companyId", "name");

-- CreateIndex
CREATE INDEX "DeviceGroupMember_deviceId_idx" ON "DeviceGroupMember"("deviceId");

-- CreateIndex
CREATE INDEX "DeviceHealthRecord_deviceId_checkedAt_idx" ON "DeviceHealthRecord"("deviceId", "checkedAt");

-- CreateIndex
CREATE INDEX "DeviceHealthRecord_companyId_checkedAt_idx" ON "DeviceHealthRecord"("companyId", "checkedAt");

-- CreateIndex
CREATE INDEX "SecurityEvent_companyId_occurredAt_idx" ON "SecurityEvent"("companyId", "occurredAt");

-- CreateIndex
CREATE INDEX "SecurityEvent_companyId_status_idx" ON "SecurityEvent"("companyId", "status");

-- CreateIndex
CREATE INDEX "SecurityEvent_deviceId_occurredAt_idx" ON "SecurityEvent"("deviceId", "occurredAt");

-- CreateIndex
CREATE INDEX "SecurityEvent_severity_idx" ON "SecurityEvent"("severity");

-- CreateIndex
CREATE UNIQUE INDEX "SecurityEvent_deviceId_externalEventId_key" ON "SecurityEvent"("deviceId", "externalEventId");

-- CreateIndex
CREATE INDEX "EventAcknowledgement_eventId_createdAt_idx" ON "EventAcknowledgement"("eventId", "createdAt");

-- CreateIndex
CREATE INDEX "EventAcknowledgement_companyId_idx" ON "EventAcknowledgement"("companyId");

-- CreateIndex
CREATE INDEX "AuditLog_deviceId_createdAt_idx" ON "AuditLog"("deviceId", "createdAt");

-- CreateIndex
CREATE INDEX "IntegrationConfiguration_companyId_idx" ON "IntegrationConfiguration"("companyId");

-- AddForeignKey
ALTER TABLE "Device" ADD CONSTRAINT "Device_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Device" ADD CONSTRAINT "Device_integrationId_fkey" FOREIGN KEY ("integrationId") REFERENCES "Integration"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Device" ADD CONSTRAINT "Device_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceCredential" ADD CONSTRAINT "DeviceCredential_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceCredential" ADD CONSTRAINT "DeviceCredential_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceChannel" ADD CONSTRAINT "DeviceChannel_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceChannel" ADD CONSTRAINT "DeviceChannel_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceGroup" ADD CONSTRAINT "DeviceGroup_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceGroupMember" ADD CONSTRAINT "DeviceGroupMember_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "DeviceGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceGroupMember" ADD CONSTRAINT "DeviceGroupMember_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceHealthRecord" ADD CONSTRAINT "DeviceHealthRecord_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceHealthRecord" ADD CONSTRAINT "DeviceHealthRecord_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SecurityEvent" ADD CONSTRAINT "SecurityEvent_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SecurityEvent" ADD CONSTRAINT "SecurityEvent_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SecurityEvent" ADD CONSTRAINT "SecurityEvent_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "DeviceChannel"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SecurityEvent" ADD CONSTRAINT "SecurityEvent_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SecurityEvent" ADD CONSTRAINT "SecurityEvent_acknowledgedById_fkey" FOREIGN KEY ("acknowledgedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventAcknowledgement" ADD CONSTRAINT "EventAcknowledgement_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventAcknowledgement" ADD CONSTRAINT "EventAcknowledgement_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "SecurityEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventAcknowledgement" ADD CONSTRAINT "EventAcknowledgement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
