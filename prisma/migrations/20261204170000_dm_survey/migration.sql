-- CreateEnum
CREATE TYPE "SurveyResponseStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED', 'DISQUALIFIED');

-- AlterTable
ALTER TABLE "Automation" ADD COLUMN     "surveyEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "surveyIntroMessage" TEXT,
ADD COLUMN     "surveyQuestions" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "surveyDisqualifyMessage" TEXT,
ADD COLUMN     "surveyWhatsappNumber" TEXT,
ADD COLUMN     "surveyWhatsappButtonLabel" TEXT,
ADD COLUMN     "surveyWhatsappPrefill" TEXT;

-- CreateTable
CREATE TABLE "SurveyResponse" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "automationId" TEXT NOT NULL,
    "instagramAccountId" TEXT NOT NULL,
    "respondentId" TEXT NOT NULL,
    "respondentName" TEXT,
    "status" "SurveyResponseStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "currentStep" INTEGER NOT NULL DEFAULT 0,
    "answers" JSONB NOT NULL DEFAULT '[]',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "SurveyResponse_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SurveyResponse_workspaceId_idx" ON "SurveyResponse"("workspaceId");

-- CreateIndex
CREATE INDEX "SurveyResponse_instagramAccountId_respondentId_status_idx" ON "SurveyResponse"("instagramAccountId", "respondentId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "SurveyResponse_automationId_respondentId_key" ON "SurveyResponse"("automationId", "respondentId");

-- AddForeignKey
ALTER TABLE "SurveyResponse" ADD CONSTRAINT "SurveyResponse_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SurveyResponse" ADD CONSTRAINT "SurveyResponse_automationId_fkey" FOREIGN KEY ("automationId") REFERENCES "Automation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SurveyResponse" ADD CONSTRAINT "SurveyResponse_instagramAccountId_fkey" FOREIGN KEY ("instagramAccountId") REFERENCES "InstagramAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
