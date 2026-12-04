import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";
import { getCurrentWorkspaceContext } from "@/lib/workspace-access";
import { parseSurveyAnswers } from "@/lib/survey/survey";

// Answers arrive while people tap through the survey; never serve a cached list.
export const dynamic = "force-dynamic";

const MAX_RESPONSES = 5000;

/**
 * Survey responses for one campaign in the current workspace, newest first.
 * Readable by every workspace member, like the DM logs the same people see.
 */
export async function GET(request: NextRequest) {
  const context = await getCurrentWorkspaceContext();
  if (!context) {
    return NextResponse.json(
      { success: false, error: "Unauthorized" },
      { status: 401 }
    );
  }

  const automationId = request.nextUrl.searchParams.get("id");
  if (!automationId) {
    return NextResponse.json(
      { success: false, error: "Missing campaign ID" },
      { status: 400 }
    );
  }

  const automation = await prisma.automation.findFirst({
    where: { id: automationId, workspaceId: context.workspaceId },
    select: { id: true },
  });
  if (!automation) {
    return NextResponse.json(
      { success: false, error: "Campaign not found" },
      { status: 404 }
    );
  }

  const responses = await prisma.surveyResponse.findMany({
    where: { automationId, workspaceId: context.workspaceId },
    orderBy: { updatedAt: "desc" },
    take: MAX_RESPONSES,
    select: {
      id: true,
      respondentName: true,
      status: true,
      currentStep: true,
      answers: true,
      startedAt: true,
      updatedAt: true,
      completedAt: true,
    },
  });

  return NextResponse.json({
    success: true,
    data: responses.map((response) => ({
      ...response,
      answers: parseSurveyAnswers(response.answers),
    })),
  });
}
