/**
 * The in-DM survey, end to end through the DM worker: the opening DM's button
 * starts it, answer buttons (or typed answers) move it along, and the last
 * answer sends the link DM with a WhatsApp button that carries the answers.
 *
 * Survey runs live in an in-memory stand-in for the SurveyResponse table, so
 * the tests follow the real sequence of reads and conditional writes.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

type Row = {
  id: string;
  workspaceId: string;
  automationId: string;
  instagramAccountId: string;
  respondentId: string;
  respondentName: string | null;
  status: "IN_PROGRESS" | "COMPLETED" | "DISQUALIFIED";
  currentStep: number;
  answers: unknown;
  startedAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
};

const {
  mockPrisma,
  responses,
  state,
  mockSendDirectMessage,
  mockSendDirectMessageWithLinkButton,
  mockSendDirectMessageWithPostbackButtons,
  mockSendDirectMessageWithButton,
  mockQueueAdd,
  mockReserveWorkspaceDMSend,
  mockReleaseWorkspaceDMReservation,
} = vi.hoisted(() => {
  const responses = new Map<string, Row>();
  const state = { nextId: 1, automation: null as unknown };
  const key = (automationId: string, respondentId: string) =>
    `${automationId}|${respondentId}`;
  const byId = (id: string) => [...responses.values()].find((r) => r.id === id);
  const matches = (row: Row, where: Record<string, unknown>) =>
    Object.entries(where).every(([field, value]) =>
      field === "updatedAt" || field === "automation"
        ? true
        : (row as Record<string, unknown>)[field] === value
    );

  const surveyResponse = {
    findUnique: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
      const compound = where.automationId_respondentId as
        | { automationId: string; respondentId: string }
        | undefined;
      const row = compound
        ? responses.get(key(compound.automationId, compound.respondentId))
        : byId(where.id as string);
      return row ? structuredClone(row) : null;
    }),
    findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
      const row = [...responses.values()]
        .filter((r) => matches(r, where))
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0];
      return row ? { ...structuredClone(row), automation: state.automation } : null;
    }),
    create: vi.fn(async ({ data }: { data: Partial<Row> }) => {
      const k = key(data.automationId!, data.respondentId!);
      if (responses.has(k)) throw Object.assign(new Error("unique"), { code: "P2002" });
      const now = new Date();
      const row: Row = {
        id: `sr_${state.nextId++}`,
        workspaceId: data.workspaceId!,
        automationId: data.automationId!,
        instagramAccountId: data.instagramAccountId!,
        respondentId: data.respondentId!,
        respondentName: data.respondentName ?? null,
        status: "IN_PROGRESS",
        currentStep: 0,
        answers: [],
        startedAt: now,
        updatedAt: now,
        completedAt: null,
      };
      responses.set(k, row);
      return structuredClone(row);
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<Row> }) => {
      const row = byId(where.id)!;
      Object.assign(row, data, { updatedAt: new Date() });
      return structuredClone(row);
    }),
    updateMany: vi.fn(
      async ({ where, data }: { where: Record<string, unknown>; data: Partial<Row> }) => {
        const hits = [...responses.values()].filter((r) => matches(r, where));
        for (const row of hits) Object.assign(row, data, { updatedAt: new Date() });
        return { count: hits.length };
      }
    ),
    delete: vi.fn(async ({ where }: { where: { id: string } }) => {
      const row = byId(where.id)!;
      responses.delete(key(row.automationId, row.respondentId));
      return row;
    }),
  };

  return {
    responses,
    state,
    mockPrisma: {
      zernioConnection: { findUnique: vi.fn() },
      postbackDelivery: { create: vi.fn(), delete: vi.fn() },
      automation: { findMany: vi.fn(), findFirst: vi.fn() },
      dmLog: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        upsert: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
        create: vi.fn(),
      },
      instagramAccount: { findUnique: vi.fn() },
      operationalEvent: { create: vi.fn() },
      surveyResponse,
    },
    mockSendDirectMessage: vi.fn(),
    mockSendDirectMessageWithLinkButton: vi.fn(),
    mockSendDirectMessageWithPostbackButtons: vi.fn(),
    mockSendDirectMessageWithButton: vi.fn(),
    mockQueueAdd: vi.fn(),
    mockReserveWorkspaceDMSend: vi.fn(),
    mockReleaseWorkspaceDMReservation: vi.fn(),
  };
});

vi.mock("@/lib/db/client", () => ({ prisma: mockPrisma }));

vi.mock("@/lib/meta/client", () => ({
  sendPrivateReply: vi.fn(),
  sendPrivateReplyWithLinkButton: vi.fn(),
  sendPrivateReplyWithButton: vi.fn(),
  getUserFollowStatus: vi.fn().mockResolvedValue(true),
  sendDirectMessageWithButton: mockSendDirectMessageWithButton,
  sendDirectMessage: mockSendDirectMessage,
  sendDirectMessageWithLinkButton: mockSendDirectMessageWithLinkButton,
  sendDirectMessageWithPostbackButtons: mockSendDirectMessageWithPostbackButtons,
  sendCommentReply: vi.fn(),
  MetaApiError: class MetaApiError extends Error {
    code: number;
    subcode: number | undefined;
    constructor(
      code: number,
      subcode: number | undefined,
      _fbTraceId: string | undefined,
      message: string
    ) {
      super(message);
      this.code = code;
      this.subcode = subcode;
      this.name = "MetaApiError";
    }
  },
  TokenExpiredError: class TokenExpiredError extends Error {
    name = "TokenExpiredError";
  },
  RateLimitError: class RateLimitError extends Error {
    name = "RateLimitError";
  },
}));

vi.mock("@/lib/meta/oauth", () => ({ decryptToken: () => "decrypted_token" }));

vi.mock("@/lib/utils/rate-limiter", () => ({
  reserveDMSlot: vi.fn(),
  releaseDMSlot: vi.fn(),
  pauseDMSends: vi.fn(),
  recordThreadRefusal: vi.fn(),
  recordDelivery: vi.fn(),
  releaseHeldSlot: vi.fn(),
  ACCOUNT_BLOCK_PAUSE_MS: 1_800_000,
}));

vi.mock("@/lib/billing/usage", () => ({
  reserveWorkspaceDMSend: mockReserveWorkspaceDMSend,
  releaseWorkspaceDMReservation: mockReleaseWorkspaceDMReservation,
}));

vi.mock("@/lib/ops/worker-health", () => ({ recordWorkerAlert: vi.fn() }));

vi.mock("@/lib/queue/client", () => ({
  getDMQueue: () => ({ add: mockQueueAdd }),
  getRedisConnection: vi.fn(),
  POSTBACK_JOB_NAME: "process-postback",
  FOLLOWUP_JOB_NAME: "process-followup",
  MESSAGE_JOB_NAME: "process-message",
}));

vi.mock("bullmq", () => {
  function MockWorker(_name: string, processor: unknown) {
    (global as Record<string, unknown>).__surveyWorkerProcessor = processor;
    return { on: vi.fn(), close: vi.fn() };
  }
  return {
    Worker: MockWorker,
    UnrecoverableError: class UnrecoverableError extends Error {
      name = "UnrecoverableError";
    },
  };
});

import { MetaApiError } from "@/lib/meta/client";
import { createDMWorker } from "../lib/queue/dm-worker";

const surveyAutomation = {
  id: "auto_789",
  name: "TIR",
  workspaceId: "workspace_123",
  instagramAccountId: "ig_account_row_1",
  postId: "media_101",
  keywords: ["TIR"],
  dmMessage: "Thanks {username}! Guide: {link}",
  isActive: true,
  wholeWordMatch: true,
  matchAnyPost: false,
  matchAnyWord: false,
  dmTriggerEnabled: true,
  openingDmEnabled: true,
  openingDmMessage: "Six quick questions?",
  openingDmButtonLabel: "Start",
  linkButtonLabel: "Guide",
  requireFollow: false,
  followPromptMessage: null,
  followPromptButtonLabel: null,
  followUpEnabled: false,
  followUpMessage: null,
  followUpDelayMinutes: 0,
  publicReplyEnabled: false,
  publicReplyMessage: null,
  publicReplyMessages: [],
  surveyEnabled: true,
  surveyIntroMessage: "Hi {username}! A few quick questions.",
  surveyQuestions: [
    {
      id: "licence",
      text: "Which licence do you have?",
      options: [
        { label: "C" },
        { label: "CE" },
        { label: "None yet", disqualify: true },
      ],
    },
    {
      id: "german",
      text: "Your German level?",
      options: [{ label: "None" }, { label: "A1-A2" }, { label: "B1+" }],
    },
  ],
  surveyDisqualifyMessage: "Thanks {username}. Come back once you have it: {link}",
  surveyWhatsappNumber: "491512345678",
  surveyWhatsappButtonLabel: "WhatsApp",
  surveyWhatsappPrefill: "Hi, I'm {username} from Instagram:",
  instagramAccount: {
    id: "ig_account_row_1",
    instagramId: "ig_456",
    accessToken: "encrypted_token_abc",
  },
  workspace: { id: "workspace_123" },
  trackedLinks: [
    { slug: "guide1", label: null, destinationUrl: "https://example.com/guide" },
  ],
};

const RESPONDENT = "commenter_999";
const runKey = `auto_789|${RESPONDENT}`;

function processor() {
  createDMWorker();
  return (global as Record<string, unknown>).__surveyWorkerProcessor as (job: {
    name: string;
    data: Record<string, unknown>;
    id: string;
    attemptsMade: number;
  }) => Promise<void>;
}

let jobSeq = 0;
function tap(payload: string) {
  jobSeq += 1;
  return processor()({
    name: "process-postback",
    data: {
      instagramAccountId: "ig_456",
      accountConnectionId: "ig_account_row_1",
      userId: RESPONDENT,
      payload,
      mid: `mid_tap_${jobSeq}`,
    },
    id: `postback_${jobSeq}`,
    attemptsMade: 0,
  });
}

function typed(text: string) {
  jobSeq += 1;
  return processor()({
    name: "process-message",
    data: {
      instagramAccountId: "ig_456",
      accountConnectionId: "ig_account_row_1",
      messageId: `mid_msg_${jobSeq}`,
      messageText: text,
      senderId: RESPONDENT,
    },
    id: `message_${jobSeq}`,
    attemptsMade: 0,
  });
}

function questionSent(callIndex = -1) {
  const calls = mockSendDirectMessageWithPostbackButtons.mock.calls;
  const call = calls.at(callIndex);
  if (!call) return null;
  const [, , userId, text, buttons] = call;
  return { userId, text, buttons };
}

beforeEach(() => {
  vi.clearAllMocks();
  responses.clear();
  state.automation = surveyAutomation;
  mockPrisma.automation.findFirst.mockResolvedValue(surveyAutomation);
  mockPrisma.automation.findMany.mockResolvedValue([surveyAutomation]);
  mockPrisma.postbackDelivery.create.mockResolvedValue({});
  mockPrisma.postbackDelivery.delete.mockResolvedValue({});
  mockPrisma.dmLog.findUnique.mockResolvedValue(null);
  mockPrisma.dmLog.findFirst.mockResolvedValue({ commenterName: "commenter_user" });
  mockPrisma.dmLog.upsert.mockResolvedValue({});
  mockReserveWorkspaceDMSend.mockResolvedValue({
    allowed: true,
    reserved: true,
    remaining: 100,
    limit: 2000,
    periodStart: new Date("2026-12-01T00:00:00Z"),
  });
  mockReleaseWorkspaceDMReservation.mockResolvedValue({ count: 1 });
  for (const send of [
    mockSendDirectMessage,
    mockSendDirectMessageWithLinkButton,
    mockSendDirectMessageWithPostbackButtons,
    mockSendDirectMessageWithButton,
  ]) {
    send.mockResolvedValue({ recipient_id: RESPONDENT, message_id: "m" });
  }
});

describe("survey start", () => {
  it("asks the first question with answer buttons when the opening DM is tapped", async () => {
    await tap("reveal:auto_789:open");

    const question = questionSent();
    expect(question).toEqual({
      userId: RESPONDENT,
      text: "Which licence do you have?",
      buttons: [
        { title: "C", payload: "survey:auto_789:0:0" },
        { title: "CE", payload: "survey:auto_789:0:1" },
        { title: "None yet", payload: "survey:auto_789:0:2" },
      ],
    });
    // The opening DM already introduced it, and the link waits for the end.
    expect(mockSendDirectMessage).not.toHaveBeenCalled();
    expect(mockSendDirectMessageWithLinkButton).not.toHaveBeenCalled();
    expect(responses.get(runKey)).toMatchObject({
      status: "IN_PROGRESS",
      currentStep: 0,
      respondentName: "commenter_user",
    });
  });

  it("sends the intro before the first question when the survey starts from a DM keyword", async () => {
    await typed("TIR");

    expect(mockSendDirectMessage).toHaveBeenCalledWith(
      expect.anything(),
      "ig_456",
      RESPONDENT,
      "Hi commenter_user! A few quick questions."
    );
    expect(questionSent()?.text).toBe("Which licence do you have?");
    expect(mockSendDirectMessage.mock.invocationCallOrder[0]).toBeLessThan(
      mockSendDirectMessageWithPostbackButtons.mock.invocationCallOrder[0]
    );
  });

  it("asks the waiting question again on a repeat tap instead of starting over", async () => {
    await tap("reveal:auto_789:open");
    await tap("survey:auto_789:0:1");
    await tap("reveal:auto_789:open");

    expect(questionSent()?.text).toBe("Your German level?");
    expect(responses.get(runKey)?.currentStep).toBe(1);
  });

  it("leaves campaigns without a survey on the plain link DM", async () => {
    mockPrisma.automation.findFirst.mockResolvedValue({
      ...surveyAutomation,
      surveyEnabled: false,
    });
    await tap("reveal:auto_789:open");

    expect(mockSendDirectMessageWithPostbackButtons).not.toHaveBeenCalled();
    expect(mockSendDirectMessageWithLinkButton).toHaveBeenCalledTimes(1);
    expect(responses.size).toBe(0);
  });
});

describe("answers", () => {
  it("records each answer, asks the next question, and ends with the link and a prefilled WhatsApp button", async () => {
    await tap("reveal:auto_789:open");
    await tap("survey:auto_789:0:1");

    expect(questionSent()?.buttons).toEqual([
      { title: "None", payload: "survey:auto_789:1:0" },
      { title: "A1-A2", payload: "survey:auto_789:1:1" },
      { title: "B1+", payload: "survey:auto_789:1:2" },
    ]);

    await tap("survey:auto_789:1:2");

    expect(mockSendDirectMessageWithLinkButton).toHaveBeenCalledTimes(1);
    const [, , userId, text, buttons] =
      mockSendDirectMessageWithLinkButton.mock.calls[0];
    expect(userId).toBe(RESPONDENT);
    expect(text).toBe("Thanks commenter_user! Guide:");
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toMatchObject({ title: "Guide" });
    expect(buttons[0].url).toContain("/r/guide1");
    expect(buttons[1].title).toBe("WhatsApp");
    const whatsapp = new URL(buttons[1].url);
    expect(whatsapp.origin + whatsapp.pathname).toBe("https://wa.me/491512345678");
    expect(whatsapp.searchParams.get("text")).toBe(
      [
        "Hi, I'm @commenter_user from Instagram:",
        "- Which licence do you have? CE",
        "- Your German level? B1+",
      ].join("\n")
    );

    expect(responses.get(runKey)).toMatchObject({
      status: "COMPLETED",
      currentStep: 2,
      answers: [
        { step: 0, questionId: "licence", answer: "CE" },
        { step: 1, questionId: "german", answer: "B1+" },
      ],
    });
    expect(responses.get(runKey)?.completedAt).toBeInstanceOf(Date);
    expect(mockReserveWorkspaceDMSend).toHaveBeenCalledTimes(1);
    expect(mockPrisma.dmLog.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          commentId: `reveal:${RESPONDENT}`,
          commentText: "(survey completed)",
          status: "SENT",
        }),
      })
    );
  });

  it("ignores a tap on an earlier question's button", async () => {
    await tap("reveal:auto_789:open");
    await tap("survey:auto_789:0:1");
    vi.clearAllMocks();

    await tap("survey:auto_789:0:0");

    expect(mockSendDirectMessageWithPostbackButtons).not.toHaveBeenCalled();
    expect(responses.get(runKey)).toMatchObject({
      currentStep: 1,
      answers: [{ step: 0, answer: "CE" }],
    });
  });

  it("ends the survey with the disqualify message, and no link button, on a disqualifying answer", async () => {
    await tap("reveal:auto_789:open");
    await tap("survey:auto_789:0:2");

    expect(mockSendDirectMessage).toHaveBeenCalledTimes(1);
    const message = mockSendDirectMessage.mock.calls[0][3] as string;
    expect(message).toMatch(/^Thanks commenter_user\. Come back once you have it: /);
    expect(message).toContain("/r/guide1");
    expect(mockSendDirectMessageWithLinkButton).not.toHaveBeenCalled();
    expect(responses.get(runKey)?.status).toBe("DISQUALIFIED");
  });

  it("starts a run that ended early again from the first question", async () => {
    await tap("reveal:auto_789:open");
    await tap("survey:auto_789:0:2");
    await tap("reveal:auto_789:open");

    expect(questionSent()?.text).toBe("Which licence do you have?");
    expect(responses.get(runKey)).toMatchObject({
      status: "IN_PROGRESS",
      currentStep: 0,
      answers: [],
    });
  });

  it("sends the final DM again when someone who finished taps the opening DM", async () => {
    await tap("reveal:auto_789:open");
    await tap("survey:auto_789:0:0");
    await tap("survey:auto_789:1:0");
    await tap("reveal:auto_789:open");

    expect(mockSendDirectMessageWithLinkButton).toHaveBeenCalledTimes(2);
    expect(responses.get(runKey)?.status).toBe("COMPLETED");
  });

  it("puts the answer back when the next question is refused, so a retry asks it again", async () => {
    await tap("reveal:auto_789:open");
    mockSendDirectMessageWithPostbackButtons.mockRejectedValueOnce(
      new MetaApiError(10, undefined, undefined, "Application does not have permission")
    );

    await expect(tap("survey:auto_789:0:1")).rejects.toThrow();
    expect(responses.get(runKey)).toMatchObject({
      status: "IN_PROGRESS",
      currentStep: 0,
      answers: [],
    });

    await tap("survey:auto_789:0:1");
    expect(questionSent()?.text).toBe("Your German level?");
    expect(responses.get(runKey)?.currentStep).toBe(1);
  });

  it("falls back to numbered answers when Meta rejects the button template", async () => {
    mockSendDirectMessageWithPostbackButtons.mockRejectedValueOnce(
      new MetaApiError(100, undefined, undefined, "Invalid button template")
    );
    await tap("reveal:auto_789:open");

    expect(mockSendDirectMessage).toHaveBeenCalledWith(
      expect.anything(),
      "ig_456",
      RESPONDENT,
      "Which licence do you have?\n1. C\n2. CE\n3. None yet"
    );
  });
});

describe("typed answers", () => {
  it("accepts an answer typed instead of tapped, by label or by number", async () => {
    await tap("reveal:auto_789:open");
    mockPrisma.automation.findMany.mockClear();

    await typed("ce");
    expect(responses.get(runKey)?.answers).toMatchObject([{ answer: "CE" }]);
    expect(questionSent()?.text).toBe("Your German level?");
    // An answer is not also matched against campaign keywords.
    expect(mockPrisma.automation.findMany).not.toHaveBeenCalled();

    await typed("3");
    expect(responses.get(runKey)?.status).toBe("COMPLETED");
  });

  it("handles other text as a normal DM", async () => {
    await tap("reveal:auto_789:open");
    mockPrisma.automation.findMany.mockClear();

    await typed("is the salary good?");

    expect(responses.get(runKey)?.currentStep).toBe(0);
    expect(mockPrisma.automation.findMany).toHaveBeenCalled();
  });

  it("does not take the tapped answer showing up in the thread as the next answer", async () => {
    const automation = {
      ...surveyAutomation,
      surveyQuestions: [
        { id: "a", text: "First?", options: [{ label: "Yes" }, { label: "No" }] },
        { id: "b", text: "Second?", options: [{ label: "Yes" }, { label: "No" }] },
      ],
    };
    state.automation = automation;
    mockPrisma.automation.findFirst.mockResolvedValue(automation);
    mockPrisma.automation.findMany.mockResolvedValue([]);

    await tap("reveal:auto_789:open");
    await tap("survey:auto_789:0:0");
    await typed("Yes");

    expect(responses.get(runKey)).toMatchObject({
      currentStep: 1,
      status: "IN_PROGRESS",
    });
  });
});
