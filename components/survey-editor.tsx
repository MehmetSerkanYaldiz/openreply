"use client";

/**
 * Survey section of the campaign builder: the questions sent one at a time
 * after the opening DM's button, the message for answers that end the survey,
 * and the optional WhatsApp handoff. Controlled by the builder, which owns the
 * draft and turns the opening DM on when the survey is switched on.
 */

import { useI18n } from "@/lib/i18n/provider";
import {
  SURVEY_MAX_OPTIONS,
  SURVEY_MAX_QUESTIONS,
  SURVEY_OPTION_LABEL_MAX,
  SURVEY_PREFILL_MAX,
  SURVEY_QUESTION_TEXT_MAX,
} from "@/lib/survey/schema";
import { SURVEY_PRESETS, type SurveyPreset } from "@/lib/survey/presets";

export interface SurveyDraftOption {
  label: string;
  disqualify: boolean;
}

export interface SurveyDraftQuestion {
  id?: string;
  text: string;
  options: SurveyDraftOption[];
}

export interface SurveyDraft {
  enabled: boolean;
  introMessage: string;
  questions: SurveyDraftQuestion[];
  disqualifyMessage: string;
  whatsappNumber: string;
  whatsappButtonLabel: string;
  whatsappPrefill: string;
}

export const EMPTY_SURVEY: SurveyDraft = {
  enabled: false,
  introMessage: "",
  questions: [{ text: "", options: [{ label: "", disqualify: false }] }],
  disqualifyMessage: "",
  whatsappNumber: "",
  whatsappButtonLabel: "",
  whatsappPrefill: "",
};

/** The draft as the campaigns API takes it, or a problem to show instead. */
export function surveyPayload(draft: SurveyDraft):
  | { error: "questions" | "disqualify" }
  | { data: Record<string, unknown> } {
  const questions = draft.questions
    .map((question) => ({
      ...(question.id ? { id: question.id } : {}),
      text: question.text.trim(),
      options: question.options
        .map((option) => ({ label: option.label.trim(), disqualify: option.disqualify }))
        .filter((option) => option.label),
    }))
    .filter((question) => question.text || question.options.length > 0);

  if (draft.enabled) {
    if (
      questions.length === 0 ||
      questions.some((question) => !question.text || question.options.length === 0)
    ) {
      return { error: "questions" };
    }
    const endsEarly = questions.some((question) =>
      question.options.some((option) => option.disqualify)
    );
    if (endsEarly && !draft.disqualifyMessage.trim()) return { error: "disqualify" };
  }

  return {
    data: {
      surveyEnabled: draft.enabled,
      surveyIntroMessage: draft.introMessage.trim() || null,
      surveyQuestions: questions.filter(
        (question) => question.text && question.options.length > 0
      ),
      surveyDisqualifyMessage: draft.disqualifyMessage.trim() || null,
      surveyWhatsappNumber: draft.whatsappNumber.trim() || null,
      surveyWhatsappButtonLabel: draft.whatsappButtonLabel.trim() || null,
      surveyWhatsappPrefill: draft.whatsappPrefill.trim() || null,
    },
  };
}

export function surveyDraftFromCampaign(campaign: {
  surveyEnabled?: boolean;
  surveyIntroMessage?: string | null;
  surveyQuestions?: unknown;
  surveyDisqualifyMessage?: string | null;
  surveyWhatsappNumber?: string | null;
  surveyWhatsappButtonLabel?: string | null;
  surveyWhatsappPrefill?: string | null;
}): SurveyDraft {
  const stored = Array.isArray(campaign.surveyQuestions)
    ? (campaign.surveyQuestions as SurveyDraftQuestion[])
    : [];
  return {
    enabled: campaign.surveyEnabled ?? false,
    introMessage: campaign.surveyIntroMessage ?? "",
    questions:
      stored.length > 0
        ? stored.map((question) => ({
            id: question.id,
            text: question.text ?? "",
            options: (question.options ?? []).map((option) => ({
              label: option.label ?? "",
              disqualify: Boolean(option.disqualify),
            })),
          }))
        : EMPTY_SURVEY.questions,
    disqualifyMessage: campaign.surveyDisqualifyMessage ?? "",
    // Stored as bare digits; show it the way it is dialled.
    whatsappNumber: campaign.surveyWhatsappNumber
      ? `+${campaign.surveyWhatsappNumber}`
      : "",
    whatsappButtonLabel: campaign.surveyWhatsappButtonLabel ?? "",
    whatsappPrefill: campaign.surveyWhatsappPrefill ?? "",
  };
}

export function surveyDraftFromPreset(preset: SurveyPreset, current: SurveyDraft): SurveyDraft {
  return {
    enabled: true,
    introMessage: preset.surveyIntroMessage,
    questions: preset.surveyQuestions.map((question) => ({
      id: question.id,
      text: question.text,
      options: question.options.map((option) => ({
        label: option.label,
        disqualify: option.disqualify ?? false,
      })),
    })),
    disqualifyMessage: preset.surveyDisqualifyMessage,
    // The number is the account's own; a preset never replaces it.
    whatsappNumber: current.whatsappNumber,
    whatsappButtonLabel: preset.surveyWhatsappButtonLabel,
    whatsappPrefill: preset.surveyWhatsappPrefill,
  };
}

const inputClass =
  "w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 focus:border-accent/40 focus:outline-none";

export default function SurveyEditor({
  value,
  onChange,
  onLoadPreset,
  toggle,
}: {
  value: SurveyDraft;
  onChange: (next: SurveyDraft) => void;
  onLoadPreset: (preset: SurveyPreset) => void;
  toggle: React.ReactNode;
}) {
  const { t } = useI18n();

  function updateQuestion(index: number, next: SurveyDraftQuestion) {
    onChange({
      ...value,
      questions: value.questions.map((question, i) => (i === index ? next : question)),
    });
  }

  const endsEarly = value.questions.some((question) =>
    question.options.some((option) => option.disqualify)
  );

  return (
    <div className="mt-3 rounded-lg border border-border p-3">
      <div className="flex items-center justify-between">
        <span className="text-sm text-foreground">{t("a short survey first")}</span>
        {toggle}
      </div>
      {value.enabled && (
        <div className="mt-3 space-y-3">
          <p className="text-xs text-muted">
            {t(
              "Questions go out one at a time with answer buttons, after they tap the opening DM. The DM with the link follows the last answer."
            )}
          </p>
          {SURVEY_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => onLoadPreset(preset)}
              className="w-full rounded-lg border border-border py-2 text-sm text-muted hover:text-foreground"
            >
              {t("Load the {name} preset", { name: t(preset.name) })}
            </button>
          ))}
          <textarea
            value={value.introMessage}
            onChange={(e) => onChange({ ...value, introMessage: e.target.value })}
            placeholder={t("Intro when someone starts by DM (optional)")}
            rows={2}
            maxLength={1000}
            className={`${inputClass} resize-none`}
          />

          {value.questions.map((question, questionIndex) => (
            <div
              key={question.id ?? questionIndex}
              className="space-y-2 rounded-lg border border-border p-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted">
                  {t("Question {number}", { number: questionIndex + 1 })}
                </span>
                {value.questions.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        ...value,
                        questions: value.questions.filter((_, i) => i !== questionIndex),
                      })
                    }
                    className="text-xs text-muted hover:text-foreground"
                  >
                    {t("Remove")}
                  </button>
                )}
              </div>
              <textarea
                value={question.text}
                onChange={(e) =>
                  updateQuestion(questionIndex, { ...question, text: e.target.value })
                }
                placeholder={t("Question text")}
                rows={2}
                maxLength={SURVEY_QUESTION_TEXT_MAX}
                className={`${inputClass} resize-none`}
              />
              {question.options.map((option, optionIndex) => (
                <div key={optionIndex} className="flex items-center gap-2">
                  <input
                    value={option.label}
                    onChange={(e) =>
                      updateQuestion(questionIndex, {
                        ...question,
                        options: question.options.map((o, i) =>
                          i === optionIndex ? { ...o, label: e.target.value } : o
                        ),
                      })
                    }
                    placeholder={t("Answer")}
                    maxLength={SURVEY_OPTION_LABEL_MAX}
                    className={inputClass}
                  />
                  <label className="flex shrink-0 items-center gap-1 text-xs text-muted">
                    <input
                      type="checkbox"
                      checked={option.disqualify}
                      onChange={(e) =>
                        updateQuestion(questionIndex, {
                          ...question,
                          options: question.options.map((o, i) =>
                            i === optionIndex ? { ...o, disqualify: e.target.checked } : o
                          ),
                        })
                      }
                    />
                    {t("ends the survey")}
                  </label>
                  {question.options.length > 1 && (
                    <button
                      type="button"
                      aria-label={t("Remove")}
                      onClick={() =>
                        updateQuestion(questionIndex, {
                          ...question,
                          options: question.options.filter((_, i) => i !== optionIndex),
                        })
                      }
                      className="shrink-0 px-1 text-muted hover:text-foreground"
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
              {question.options.length < SURVEY_MAX_OPTIONS && (
                <button
                  type="button"
                  onClick={() =>
                    updateQuestion(questionIndex, {
                      ...question,
                      options: [...question.options, { label: "", disqualify: false }],
                    })
                  }
                  className="text-xs text-muted hover:text-foreground"
                >
                  {t("+ Add an answer")}
                </button>
              )}
            </div>
          ))}
          {value.questions.length < SURVEY_MAX_QUESTIONS && (
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...value,
                  questions: [
                    ...value.questions,
                    { text: "", options: [{ label: "", disqualify: false }] },
                  ],
                })
              }
              className="w-full rounded-lg border border-border py-2 text-sm text-muted hover:text-foreground"
            >
              {t("+ Add a question")}
            </button>
          )}

          {endsEarly && (
            <textarea
              value={value.disqualifyMessage}
              onChange={(e) => onChange({ ...value, disqualifyMessage: e.target.value })}
              placeholder={t("Message when an answer ends the survey")}
              rows={2}
              maxLength={1000}
              className={`${inputClass} resize-none`}
            />
          )}

          <div className="space-y-2 border-t border-border pt-3">
            <input
              value={value.whatsappNumber}
              onChange={(e) => onChange({ ...value, whatsappNumber: e.target.value })}
              placeholder={t("WhatsApp number with country code (optional)")}
              inputMode="tel"
              maxLength={32}
              className={inputClass}
            />
            {value.whatsappNumber.trim() && (
              <>
                <input
                  value={value.whatsappButtonLabel}
                  onChange={(e) =>
                    onChange({ ...value, whatsappButtonLabel: e.target.value })
                  }
                  placeholder={t("WhatsApp button label")}
                  maxLength={SURVEY_OPTION_LABEL_MAX}
                  className={inputClass}
                />
                <input
                  value={value.whatsappPrefill}
                  onChange={(e) => onChange({ ...value, whatsappPrefill: e.target.value })}
                  placeholder={t("First line of the WhatsApp message")}
                  maxLength={SURVEY_PREFILL_MAX}
                  className={inputClass}
                />
              </>
            )}
          </div>
          <p className="text-xs text-muted">
            {t(
              "Up to 3 answers per question, 20 characters each. With a WhatsApp number, the last DM gets a button that opens WhatsApp with their answers filled in."
            )}{" "}
            {"{username}"} {t("personalizes.")}
          </p>
        </div>
      )}
    </div>
  );
}
