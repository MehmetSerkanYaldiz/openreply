/**
 * The in-DM survey against a real Postgres: the migration, the campaigns API's
 * survey rules, and the DM worker's survey queries (relation filters, the
 * unique run per person, conditional answer claims) as Prisma runs them.
 *
 *   TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:55432/postgres \
 *     npx vitest run __tests__/survey.db.test.ts
 *
 * Builds the schema from prisma/migrations in a throwaway Postgres schema and
 * drops it afterwards. Instagram sends are mocked; nothing leaves the machine.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { Client } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "../app/generated/prisma/client";

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const MIGRATIONS_DIR = path.join(__dirname, "..", "prisma", "migrations");

const state = vi.hoisted(() => ({
  db: undefined as unknown as import("../app/generated/prisma/client").PrismaClient,
  workspaceId: "",
}));

const sends = vi.hoisted(() => ({
  postbackButtons: vi.fn(),
  linkButtons: vi.fn(),
  text: vi.fn(),
}));

vi.mock("@/lib/db/client", () => ({
  get prisma() {
    return state.db;
  },
}));
vi.mock("@/lib/auth", () => ({
  getCurrentWorkspaceId: async () => state.workspaceId,
}));
vi.mock("@/lib/workspace-access", () => ({
  canManageWorkspace: () => true,
  getCurrentWorkspaceContext: async () => ({
    userId: "user_test",
    workspaceId: state.workspaceId,
    role: "OWNER",
  }),
}));
vi.mock("@/lib/meta/client", () => ({
  sendDirectMessageWithPostbackButtons: sends.postbackButtons,
  sendDirectMessageWithLinkButton: sends.linkButtons,
  sendDirectMessage: sends.text,
  sendDirectMessageWithButton: vi.fn(),
  sendPrivateReply: vi.fn(),
  sendPrivateReplyWithButton: vi.fn(),
  sendPrivateReplyWithLinkButton: vi.fn(),
  sendCommentReply: vi.fn(),
  getUserFollowStatus: vi.fn().mockResolvedValue(true),
  MetaApiError: class MetaApiError extends Error {},
  TokenExpiredError: class TokenExpiredError extends Error {},
  RateLimitError: class RateLimitError extends Error {},
  PermissionError: class PermissionError extends Error {},
}));
vi.mock("@/lib/meta/oauth", () => ({ decryptToken: () => "token" }));
vi.mock("@/lib/instagram/recipient-name", () => ({
  resolveRecipientName: async () => "driver_ali",
}));
vi.mock("@/lib/queue/client", () => ({
  getDMQueue: () => ({ add: vi.fn() }),
  getRedisConnection: vi.fn(),
  POSTBACK_JOB_NAME: "process-postback",
  FOLLOWUP_JOB_NAME: "process-followup",
  MESSAGE_JOB_NAME: "process-message",
}));
vi.mock("@/lib/utils/rate-limiter", () => ({
  reserveDMSlot: vi.fn(),
  releaseDMSlot: vi.fn(),
  pauseDMSends: vi.fn(),
  recordThreadRefusal: vi.fn(),
  recordDelivery: vi.fn(),
  releaseHeldSlot: vi.fn(),
  ACCOUNT_BLOCK_PAUSE_MS: 1_800_000,
}));
vi.mock("@/lib/ops/worker-health", () => ({ recordWorkerAlert: vi.fn() }));
vi.mock("bullmq", () => {
  function MockWorker(_name: string, processor: unknown) {
    (global as Record<string, unknown>).__surveyDbProcessor = processor;
    return { on: vi.fn(), close: vi.fn() };
  }
  return {
    Worker: MockWorker,
    UnrecoverableError: class UnrecoverableError extends Error {},
  };
});

import { PATCH, POST } from "../app/api/automations/route";
import { GET as getResponses } from "../app/api/automations/survey-responses/route";
import { duplicateCampaign } from "../lib/campaigns/duplicate";
import { createDMWorker } from "../lib/queue/dm-worker";
import { SURVEY_PRESETS } from "../lib/survey/presets";

const schema = `survey_${randomBytes(4).toString("hex")}`;
let sql: Client;

const preset = SURVEY_PRESETS[0];

function jsonRequest(method: string, url: string, body?: unknown) {
  return new NextRequest(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const surveyCampaign = {
  name: "Almanya TIR",
  instagramAccountId: "account_test",
  matchAnyPost: true,
  keywords: ["TIR"],
  dmTriggerEnabled: true,
  dmMessage: preset.dmMessage,
  openingDmEnabled: true,
  openingDmMessage: preset.openingDmMessage,
  openingDmButtonLabel: preset.openingDmButtonLabel,
  trackedDestinationUrl: "https://example.com/kod95",
  linkButtonLabel: "Rehberi aç",
  surveyEnabled: true,
  surveyIntroMessage: preset.surveyIntroMessage,
  surveyQuestions: preset.surveyQuestions,
  surveyDisqualifyMessage: preset.surveyDisqualifyMessage,
  surveyWhatsappNumber: "+49 151 2345 678",
  surveyWhatsappButtonLabel: preset.surveyWhatsappButtonLabel,
  surveyWhatsappPrefill: preset.surveyWhatsappPrefill,
};

let jobSeq = 0;
function run(name: string, data: Record<string, unknown>) {
  jobSeq += 1;
  const processor = (global as Record<string, unknown>).__surveyDbProcessor as (job: {
    name: string;
    data: Record<string, unknown>;
    id: string;
    attemptsMade: number;
  }) => Promise<void>;
  return processor({ name, data, id: `job_${jobSeq}`, attemptsMade: 0 });
}
const tap = (payload: string) =>
  run("process-postback", {
    instagramAccountId: "ig_survey_test",
    accountConnectionId: "account_test",
    userId: "igsid_ali",
    payload,
    mid: `mid_${jobSeq + 1}`,
  });
const typed = (text: string) =>
  run("process-message", {
    instagramAccountId: "ig_survey_test",
    accountConnectionId: "account_test",
    messageId: `mid_text_${jobSeq + 1}`,
    messageText: text,
    senderId: "igsid_ali",
  });

describe.skipIf(!DATABASE_URL)("in-DM survey on a real Postgres", () => {
  let campaignId = "";

  beforeAll(async () => {
    sql = new Client({ connectionString: DATABASE_URL });
    await sql.connect();
    await sql.query(`CREATE SCHEMA "${schema}"`);
    await sql.query(`SET search_path TO "${schema}"`);
    const dirs = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    for (const dir of dirs) {
      await sql.query(readFileSync(path.join(MIGRATIONS_DIR, dir, "migration.sql"), "utf8"));
    }
    await sql.query(`
      INSERT INTO "User" ("id", "email", "updatedAt") VALUES ('user_test', 'survey@test.dev', now());
      INSERT INTO "Workspace" ("id", "name", "ownerId", "updatedAt")
        VALUES ('workspace_test', 'Survey', 'user_test', now());
      INSERT INTO "InstagramAccount" ("id", "workspaceId", "instagramId", "username", "accessToken", "updatedAt")
        VALUES ('account_test', 'workspace_test', 'ig_survey_test', 'viaportal', 'token', now());
    `);
    state.db = new PrismaClient({
      adapter: new PrismaPg({ connectionString: DATABASE_URL }, { schema }),
    });
    state.workspaceId = "workspace_test";
    createDMWorker();
  }, 60_000);

  afterAll(async () => {
    await state.db?.$disconnect();
    if (sql) {
      await sql.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await sql.end();
    }
  });

  beforeEach(() => {
    for (const send of Object.values(sends)) {
      send.mockReset().mockResolvedValue({ recipient_id: "igsid_ali", message_id: "m" });
    }
  });

  describe("campaigns API", () => {
    it("stores a survey with question ids and the WhatsApp number as digits", async () => {
      const res = await POST(jsonRequest("POST", "http://localhost/api/automations", surveyCampaign));
      expect(res.status).toBe(201);
      campaignId = (await res.json()).data.id;

      const stored = await state.db.automation.findUniqueOrThrow({ where: { id: campaignId } });
      expect(stored.surveyEnabled).toBe(true);
      expect(stored.surveyWhatsappNumber).toBe("491512345678");
      expect(
        (stored.surveyQuestions as { id: string }[]).map((question) => question.id)
      ).toEqual(["ehliyet", "src", "deneyim", "almanca", "yas45", "aile"]);
    });

    it("refuses a survey without the opening DM that starts it", async () => {
      const res = await POST(
        jsonRequest("POST", "http://localhost/api/automations", {
          ...surveyCampaign,
          openingDmEnabled: false,
        })
      );
      expect(res.status).toBe(400);
    });

    it("checks an update against the campaign as it will be saved", async () => {
      const off = await PATCH(
        jsonRequest("PATCH", `http://localhost/api/automations?id=${campaignId}`, {
          openingDmEnabled: false,
        })
      );
      expect(off.status).toBe(400);

      const noMessage = await PATCH(
        jsonRequest("PATCH", `http://localhost/api/automations?id=${campaignId}`, {
          surveyDisqualifyMessage: "",
        })
      );
      expect(noMessage.status).toBe(400);

      const rename = await PATCH(
        jsonRequest("PATCH", `http://localhost/api/automations?id=${campaignId}`, {
          name: "Almanya TIR v2",
        })
      );
      expect(rename.status).toBe(200);
    });

    it("copies the survey when the campaign is duplicated", async () => {
      const copy = await duplicateCampaign({ automationId: campaignId, workspaceId: "workspace_test" });
      expect(copy?.surveyQuestions).toEqual(
        (await state.db.automation.findUniqueOrThrow({ where: { id: campaignId } })).surveyQuestions
      );
      await state.db.automation.delete({ where: { id: copy!.id } });
    });
  });

  describe("DM worker", () => {
    it("runs the survey from the opening DM's button to the WhatsApp handoff", async () => {
      await tap(`reveal:${campaignId}:open`);
      expect(sends.postbackButtons).toHaveBeenCalledTimes(1);
      expect(sends.postbackButtons.mock.calls[0][3]).toBe("Hangi ehliyetin var?");

      // Tapped, then typed, answers.
      await tap(`survey:${campaignId}:0:1`);
      await typed("var");
      await tap(`survey:${campaignId}:2:2`);
      await typed("1");
      // A stale tap on an earlier question changes nothing.
      await tap(`survey:${campaignId}:0:0`);
      await tap(`survey:${campaignId}:4:1`);
      await tap(`survey:${campaignId}:5:0`);

      const response = await state.db.surveyResponse.findUniqueOrThrow({
        where: {
          automationId_respondentId: { automationId: campaignId, respondentId: "igsid_ali" },
        },
      });
      expect(response.status).toBe("COMPLETED");
      expect(response.respondentName).toBe("driver_ali");
      expect(
        (response.answers as { answer: string }[]).map((answer) => answer.answer)
      ).toEqual(["CE", "Var", "5 yıldan fazla", "Hiç yok", "Hayır", "Evet"]);

      expect(sends.linkButtons).toHaveBeenCalledTimes(1);
      const buttons = sends.linkButtons.mock.calls[0][4] as { title: string; url: string }[];
      expect(buttons.map((button) => button.title)).toEqual(["Rehberi aç", "WhatsApp'tan yaz"]);
      const whatsapp = new URL(buttons[1].url);
      expect(whatsapp.pathname).toBe("/491512345678");
      expect(whatsapp.searchParams.get("text")).toContain("(@driver_ali)");
      expect(whatsapp.searchParams.get("text")).toContain("- Hangi ehliyetin var? CE");

      const log = await state.db.dmLog.findUniqueOrThrow({
        where: {
          automationId_commentId: { automationId: campaignId, commentId: "reveal:igsid_ali" },
        },
      });
      expect(log.status).toBe("SENT");
    });

    it("lists the responses for the campaign", async () => {
      const res = await getResponses(
        new NextRequest(`http://localhost/api/automations/survey-responses?id=${campaignId}`)
      );
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(body.data).toHaveLength(1);
      expect(body.data[0]).toMatchObject({ respondentName: "driver_ali", status: "COMPLETED" });
    });

    it("ends early on a disqualifying answer and starts over on the next tap", async () => {
      await state.db.surveyResponse.deleteMany({});
      await tap(`reveal:${campaignId}:open`);
      await tap(`survey:${campaignId}:0:2`);
      expect(sends.text).toHaveBeenCalledWith(
        expect.anything(),
        "ig_survey_test",
        "igsid_ali",
        expect.stringContaining("C veya CE ehliyeti gerekiyor")
      );
      expect(
        (await state.db.surveyResponse.findFirstOrThrow({})).status
      ).toBe("DISQUALIFIED");

      await tap(`reveal:${campaignId}:open`);
      expect(await state.db.surveyResponse.findFirstOrThrow({})).toMatchObject({
        status: "IN_PROGRESS",
        currentStep: 0,
      });
    });

    it("removes a person's runs with the campaign", async () => {
      await state.db.automation.delete({ where: { id: campaignId } });
      expect(await state.db.surveyResponse.count()).toBe(0);
    });
  });
});
