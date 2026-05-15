-- CreateTable
CREATE TABLE "AutomationSettings" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "linkedInEmail" TEXT,
    "linkedInPassword" TEXT,
    "dryRun" BOOLEAN,
    "headless" BOOLEAN,
    "phoneNumber" TEXT,
    "expectedSalary" TEXT,
    "workAuthorization" TEXT,
    "noticePeriod" TEXT,
    "coverLetter" TEXT,
    "linkedInHeadline" TEXT,
    "yearsPython" TEXT,
    "yearsSql" TEXT,
    "yearsExcel" TEXT,
    "willingToRelocate" TEXT,
    "contractorPreference" TEXT,
    "sponsorshipNeeded" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AutomationSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AutomationSettings_profileId_key" ON "AutomationSettings"("profileId");

-- AddForeignKey
ALTER TABLE "AutomationSettings" ADD CONSTRAINT "AutomationSettings_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
