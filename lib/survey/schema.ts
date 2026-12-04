import { z } from "zod";

/**
 * Validation for a campaign's in-DM survey. Shared by the campaigns API and the
 * DM worker, so a survey the API accepted is the survey the worker runs.
 *
 * The limits are Instagram's: answers are postback buttons on a button
 * template, which allows at most 3 buttons with titles of up to 20 characters,
 * and 640 characters of text above them.
 */
export const SURVEY_MAX_QUESTIONS = 10;
export const SURVEY_MAX_OPTIONS = 3;
export const SURVEY_OPTION_LABEL_MAX = 20;
export const SURVEY_QUESTION_TEXT_MAX = 640;
export const SURVEY_PREFILL_MAX = 300;

export const surveyOptionSchema = z.object({
  label: z.string().trim().min(1).max(SURVEY_OPTION_LABEL_MAX),
  // Choosing this answer ends the survey with the disqualify message instead
  // of the link.
  disqualify: z.boolean().optional().default(false),
});

export const surveyQuestionSchema = z.object({
  id: z.string().trim().min(1).max(40).optional(),
  text: z.string().trim().min(1).max(SURVEY_QUESTION_TEXT_MAX),
  options: z.array(surveyOptionSchema).min(1).max(SURVEY_MAX_OPTIONS),
});

export const surveyQuestionsSchema = z
  .array(surveyQuestionSchema)
  .max(SURVEY_MAX_QUESTIONS);

export type SurveyOption = z.output<typeof surveyOptionSchema>;
export type SurveyQuestionInput = z.input<typeof surveyQuestionSchema>;
export type SurveyQuestion = z.output<typeof surveyQuestionSchema> & {
  id: string;
};

/**
 * A WhatsApp number as wa.me expects it: digits only, country code first.
 * Accepts the ways people usually type one ("+49 151 2345 678",
 * "0049-151-2345678"). Returns null for anything that is not a plausible
 * international number.
 */
export function normalizeWhatsappNumber(
  value: string | null | undefined
): string | null {
  if (!value) return null;
  // Separators people type ("+49 (151) 234-5678") go; what is left must be
  // digits, with at most one leading "+".
  const compact = value.replace(/[\s().-]/g, "");
  if (!/^\+?\d+$/.test(compact)) return null;
  let digits = compact.replace(/^\+/, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  // E.164 allows up to 15 digits; anything under 8 cannot carry a country code.
  if (digits.length < 8 || digits.length > 15 || digits.startsWith("0")) {
    return null;
  }
  return digits;
}

export const surveyWhatsappNumberSchema = z
  .string()
  .max(32)
  .refine((value) => !value.trim() || normalizeWhatsappNumber(value) !== null, {
    message: "Enter the WhatsApp number with its country code, e.g. +49 151 2345678",
  });

/** Fields shared by the create and update schemas. */
export const surveyFieldsSchema = {
  surveyEnabled: z.boolean().optional(),
  surveyIntroMessage: z.string().max(1000).optional().nullable(),
  surveyQuestions: surveyQuestionsSchema.optional(),
  surveyDisqualifyMessage: z.string().max(1000).optional().nullable(),
  surveyWhatsappNumber: surveyWhatsappNumberSchema.optional().nullable(),
  surveyWhatsappButtonLabel: z
    .string()
    .max(SURVEY_OPTION_LABEL_MAX)
    .optional()
    .nullable(),
  surveyWhatsappPrefill: z.string().max(SURVEY_PREFILL_MAX).optional().nullable(),
};

export interface SurveyConfigCheck {
  surveyEnabled: boolean;
  openingDmEnabled: boolean;
  surveyQuestions: { options: { disqualify?: boolean }[] }[];
  surveyDisqualifyMessage: string | null | undefined;
}

/**
 * Cross-field rules for a survey, checked on the campaign as it will be saved
 * (for an update: the stored row with the changes applied). Returns an error
 * message, or null when the survey is valid or switched off.
 */
export function checkSurveyConfig(config: SurveyConfigCheck): string | null {
  if (!config.surveyEnabled) return null;
  if (config.surveyQuestions.length === 0) {
    return "A survey needs at least one question";
  }
  // Instagram allows one private reply per comment, and answers need an open
  // conversation. The opening DM's button opens it, so the survey starts there.
  if (!config.openingDmEnabled) {
    return "A survey starts from the opening DM's button: turn on the opening DM";
  }
  const hasDisqualifyingAnswer = config.surveyQuestions.some((question) =>
    question.options.some((option) => option.disqualify)
  );
  if (hasDisqualifyingAnswer && !config.surveyDisqualifyMessage?.trim()) {
    return "Add the message sent when an answer ends the survey";
  }
  return null;
}

/**
 * Parse stored questions, giving each a stable id. Invalid stored data yields
 * an empty survey rather than an exception in the worker.
 */
export function parseSurveyQuestions(value: unknown): SurveyQuestion[] {
  const parsed = surveyQuestionsSchema.safeParse(value);
  if (!parsed.success) return [];
  return withQuestionIds(parsed.data);
}

/** Fill in missing question ids (q1, q2, …) without changing existing ones. */
export function withQuestionIds(
  questions: z.output<typeof surveyQuestionsSchema>
): SurveyQuestion[] {
  const used = new Set(
    questions.map((question) => question.id).filter((id): id is string => !!id)
  );
  let next = 1;
  return questions.map((question) => {
    if (question.id) return { ...question, id: question.id };
    while (used.has(`q${next}`)) next += 1;
    const id = `q${next}`;
    used.add(id);
    return { ...question, id };
  });
}
