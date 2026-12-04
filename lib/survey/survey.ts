import type { SurveyQuestion } from "./schema";
import { SURVEY_PREFILL_MAX } from "./schema";

/** One stored answer. `answer` is the option label, copied when answered. */
export interface SurveyAnswer {
  step: number;
  questionId: string;
  question: string;
  answer: string;
  disqualify?: boolean;
}

const PAYLOAD_PREFIX = "survey:";

/**
 * Postback payload for one answer button. Automation ids are cuids and contain
 * no colon, so the parts split back unambiguously.
 */
export function buildSurveyPayload(
  automationId: string,
  step: number,
  optionIndex: number
): string {
  return `${PAYLOAD_PREFIX}${automationId}:${step}:${optionIndex}`;
}

export function isSurveyPayload(payload: string): boolean {
  return payload.startsWith(PAYLOAD_PREFIX);
}

export function parseSurveyPayload(
  payload: string
): { automationId: string; step: number; optionIndex: number } | null {
  if (!isSurveyPayload(payload)) return null;
  const parts = payload.slice(PAYLOAD_PREFIX.length).split(":");
  if (parts.length !== 3) return null;
  const [automationId, stepText, optionText] = parts;
  if (!automationId || !/^\d{1,3}$/.test(stepText) || !/^\d{1,2}$/.test(optionText)) {
    return null;
  }
  return {
    automationId,
    step: Number(stepText),
    optionIndex: Number(optionText),
  };
}

/** Lowercase, strip accents and punctuation, collapse spaces. */
export function normalizeAnswerText(text: string): string {
  return text
    .toLocaleLowerCase("tr-TR")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    // Dotless ı has no decomposition; fold it so "Yok"/"yok", "Hayır"/"hayir" match.
    .replace(/ı/g, "i")
    .replace(/[^\p{L}\p{N}+]+/gu, " ")
    .trim();
}

/**
 * Match a typed reply to one of the question's answers: its number ("2") or
 * its label, ignoring case, accents and punctuation ("ce", "CE!", "Henüz yok").
 * Returns the option index, or null when the text is not an answer.
 */
export function matchTypedAnswer(
  text: string,
  question: { options: { label: string }[] }
): number | null {
  const normalized = normalizeAnswerText(text);
  if (!normalized) return null;

  if (/^\d{1,2}$/.test(normalized)) {
    const index = Number(normalized) - 1;
    return index >= 0 && index < question.options.length ? index : null;
  }

  const index = question.options.findIndex(
    (option) => normalizeAnswerText(option.label) === normalized
  );
  return index >= 0 ? index : null;
}

/**
 * The answer list after answering `step`: earlier answers are kept, anything
 * recorded for this step or later (from an abandoned earlier run) is dropped.
 */
export function recordAnswer(
  previous: unknown,
  step: number,
  question: SurveyQuestion,
  optionIndex: number
): SurveyAnswer[] {
  const option = question.options[optionIndex];
  const kept = parseSurveyAnswers(previous).filter((answer) => answer.step < step);
  return [
    ...kept,
    {
      step,
      questionId: question.id,
      question: question.text,
      answer: option.label,
      ...(option.disqualify ? { disqualify: true } : {}),
    },
  ];
}

export function parseSurveyAnswers(value: unknown): SurveyAnswer[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is SurveyAnswer =>
      typeof item === "object" &&
      item !== null &&
      typeof (item as SurveyAnswer).step === "number" &&
      typeof (item as SurveyAnswer).question === "string" &&
      typeof (item as SurveyAnswer).answer === "string"
  );
}

/**
 * The text a WhatsApp chat opens with: the campaign's first line, then one line
 * per answer. `{username}` in the first line becomes the Instagram handle so
 * the team can match the chat to the Instagram conversation.
 */
export function buildWhatsappPrefill({
  prefill,
  username,
  answers,
}: {
  prefill: string | null | undefined;
  username: string | null | undefined;
  answers: SurveyAnswer[];
}): string {
  const handle = username ? `@${username.replace(/^@/, "")}` : "";
  const header = (prefill?.trim() || "Hi! I'm {username} from Instagram.")
    .slice(0, SURVEY_PREFILL_MAX)
    .replace(/\{username\}/gi, handle)
    .replace(/\s{2,}/g, " ")
    .trim();
  const lines = answers.map(
    (answer) => `- ${shortenQuestion(answer.question)} ${answer.answer}`
  );
  return [header, ...lines].filter(Boolean).join("\n");
}

// The prefill rides in the button's URL, so long questions are cut: the team
// knows the questions, the answers are what they need. On a long question a
// note in brackets ("(… why we ask …)") goes first; short ones stay whole.
const PREFILL_QUESTION_MAX = 60;
function shortenQuestion(question: string): string {
  let text = question.replace(/\s+/g, " ").trim();
  if (text.length <= PREFILL_QUESTION_MAX) return text;
  text = text.replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
  return text.length <= PREFILL_QUESTION_MAX
    ? text
    : `${text.slice(0, PREFILL_QUESTION_MAX - 1).trimEnd()}…`;
}

export function buildWhatsappUrl(number: string, text: string): string {
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}

export interface SurveyResponseRow {
  respondentName: string | null;
  status: "IN_PROGRESS" | "COMPLETED" | "DISQUALIFIED";
  answers: SurveyAnswer[];
  startedAt: string | Date;
  updatedAt: string | Date;
}

function csvCell(value: string): string {
  // A cell a spreadsheet would read as a formula is shown as text instead.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * Responses as CSV, one row per person and one column per question (in the
 * order the questions were answered). Starts with a byte order mark so Excel
 * opens Turkish and other non-ASCII text correctly.
 */
export function surveyResponsesCsv(
  rows: SurveyResponseRow[],
  labels: { started: string; updated: string; user: string; status: string },
  statusLabel: (status: SurveyResponseRow["status"]) => string
): string {
  const questions: string[] = [];
  for (const row of rows) {
    for (const answer of [...row.answers].sort((a, b) => a.step - b.step)) {
      if (!questions.includes(answer.question)) questions.push(answer.question);
    }
  }
  const header = [labels.started, labels.updated, labels.user, labels.status, ...questions];
  const lines = rows.map((row) => {
    const byQuestion = new Map(row.answers.map((a) => [a.question, a.answer]));
    return [
      new Date(row.startedAt).toISOString(),
      new Date(row.updatedAt).toISOString(),
      row.respondentName ? `@${row.respondentName}` : "",
      statusLabel(row.status),
      ...questions.map((question) => byQuestion.get(question) ?? ""),
    ];
  });
  return "﻿" + [header, ...lines].map((line) => line.map(csvCell).join(",")).join("\r\n");
}
