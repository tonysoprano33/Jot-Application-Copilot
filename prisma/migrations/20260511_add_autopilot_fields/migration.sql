-- AlterTable
ALTER TABLE "AutomationSettings"
ADD COLUMN "autopilotEnabled" BOOLEAN,
ADD COLUMN "autopilotExecuteApply" BOOLEAN,
ADD COLUMN "autopilotIntervalMinutes" INTEGER,
ADD COLUMN "autopilotLastTickAt" TIMESTAMP(3),
ADD COLUMN "autopilotLastStatus" TEXT,
ADD COLUMN "autopilotLastMessage" TEXT;
