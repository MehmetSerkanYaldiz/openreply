import { describe, expect, it } from "vitest";
import {
  checkSurveyConfig,
  normalizeWhatsappNumber,
  parseSurveyQuestions,
  surveyQuestionsSchema,
  withQuestionIds,
} from "../lib/survey/schema";
import {
  buildSurveyPayload,
  buildWhatsappPrefill,
  buildWhatsappUrl,
  matchTypedAnswer,
  parseSurveyPayload,
  recordAnswer,
} from "../lib/survey/survey";
import { SURVEY_PRESETS } from "../lib/survey/presets";

describe("survey payloads", () => {
  it("round-trips an answer button's payload", () => {
    const payload = buildSurveyPayload("cmabc123", 4, 2);
    expect(payload).toBe("survey:cmabc123:4:2");
    expect(parseSurveyPayload(payload)).toEqual({
      automationId: "cmabc123",
      step: 4,
      optionIndex: 2,
    });
  });

  it("rejects payloads it did not build", () => {
    for (const payload of [
      "reveal:cmabc123",
      "survey:",
      "survey:cmabc123:1",
      "survey:cmabc123:x:1",
      "survey:cmabc123:1:2:3",
      "survey::1:2",
    ]) {
      expect(parseSurveyPayload(payload), payload).toBeNull();
    }
  });
});

describe("typed answers", () => {
  const licence = {
    options: [{ label: "C" }, { label: "CE" }, { label: "Henüz yok" }],
  };
  const yesNo = { options: [{ label: "Evet" }, { label: "Hayır" }] };

  it("matches the answer's number", () => {
    expect(matchTypedAnswer("2", licence)).toBe(1);
    expect(matchTypedAnswer(" 3. ", licence)).toBe(2);
    expect(matchTypedAnswer("4", licence)).toBeNull();
    expect(matchTypedAnswer("0", licence)).toBeNull();
  });

  it("matches the label whatever the case, accents and punctuation", () => {
    expect(matchTypedAnswer("ce", licence)).toBe(1);
    expect(matchTypedAnswer("CE!", licence)).toBe(1);
    expect(matchTypedAnswer("henuz yok", licence)).toBe(2);
    expect(matchTypedAnswer("HENÜZ YOK", licence)).toBe(2);
    expect(matchTypedAnswer("hayir", yesNo)).toBe(1);
    expect(matchTypedAnswer("HAYIR", yesNo)).toBe(1);
    expect(matchTypedAnswer("EVET", yesNo)).toBe(0);
  });

  it("does not treat other text as an answer", () => {
    expect(matchTypedAnswer("CE ehliyetim var ama", licence)).toBeNull();
    expect(matchTypedAnswer("", licence)).toBeNull();
    expect(matchTypedAnswer("👍", yesNo)).toBeNull();
  });
});

describe("question storage", () => {
  it("gives questions without an id a stable one, keeping existing ids", () => {
    const parsed = surveyQuestionsSchema.parse([
      { text: "One?", options: [{ label: "A" }] },
      { id: "q1", text: "Two?", options: [{ label: "B" }] },
      { text: "Three?", options: [{ label: "C" }] },
    ]);
    expect(withQuestionIds(parsed).map((q) => q.id)).toEqual(["q2", "q1", "q3"]);
  });

  it("reads broken stored questions as no survey instead of throwing", () => {
    expect(parseSurveyQuestions(null)).toEqual([]);
    expect(parseSurveyQuestions([{ text: "No options", options: [] }])).toEqual([]);
  });

  it("holds questions to Instagram's button limits", () => {
    const tooMany = surveyQuestionsSchema.safeParse([
      {
        text: "Pick one",
        options: [{ label: "1" }, { label: "2" }, { label: "3" }, { label: "4" }],
      },
    ]);
    expect(tooMany.success).toBe(false);
    const longLabel = surveyQuestionsSchema.safeParse([
      { text: "Pick one", options: [{ label: "x".repeat(21) }] },
    ]);
    expect(longLabel.success).toBe(false);
  });

  it("replaces only the answer for the step being answered", () => {
    const [first, second] = parseSurveyQuestions([
      { id: "a", text: "A?", options: [{ label: "Yes" }, { label: "No", disqualify: true }] },
      { id: "b", text: "B?", options: [{ label: "Yes" }] },
    ]);
    const afterFirst = recordAnswer([], 0, first, 0);
    const afterSecond = recordAnswer(afterFirst, 1, second, 0);
    // Answering step 0 again drops what came after it.
    expect(recordAnswer(afterSecond, 0, first, 1)).toEqual([
      { step: 0, questionId: "a", question: "A?", answer: "No", disqualify: true },
    ]);
  });
});

describe("survey rules", () => {
  const question = { options: [{ disqualify: false }] };

  it("accepts a switched-off survey whatever it holds", () => {
    expect(
      checkSurveyConfig({
        surveyEnabled: false,
        openingDmEnabled: false,
        surveyQuestions: [],
        surveyDisqualifyMessage: null,
      })
    ).toBeNull();
  });

  it("needs questions, the opening DM, and a message for answers that end it", () => {
    const base = {
      surveyEnabled: true,
      openingDmEnabled: true,
      surveyQuestions: [question],
      surveyDisqualifyMessage: null,
    };
    expect(checkSurveyConfig(base)).toBeNull();
    expect(checkSurveyConfig({ ...base, surveyQuestions: [] })).toMatch(/at least one question/);
    expect(checkSurveyConfig({ ...base, openingDmEnabled: false })).toMatch(/opening DM/);
    expect(
      checkSurveyConfig({
        ...base,
        surveyQuestions: [{ options: [{ disqualify: true }] }],
        surveyDisqualifyMessage: "  ",
      })
    ).toMatch(/ends the survey/);
  });
});

describe("WhatsApp handoff", () => {
  it("accepts numbers the way people type them and keeps the digits wa.me wants", () => {
    expect(normalizeWhatsappNumber("+49 151 2345 678")).toBe("491512345678");
    expect(normalizeWhatsappNumber("0049-151-2345678")).toBe("491512345678");
    expect(normalizeWhatsappNumber("(+90) 532 123 45 67")).toBe("905321234567");
  });

  it("rejects numbers without a country code or with other characters", () => {
    for (const value of ["0151 2345678", "12345", "+49 151 abc", "", null]) {
      expect(normalizeWhatsappNumber(value), String(value)).toBeNull();
    }
  });

  it("opens the chat with the Instagram handle and one line per answer", () => {
    const text = buildWhatsappPrefill({
      prefill: "Merhaba, Instagram'dan yazıyorum ({username}). Anket cevaplarım:",
      username: "ahmet_tir",
      answers: [
        { step: 0, questionId: "ehliyet", question: "Hangi ehliyetin var?", answer: "CE" },
        { step: 1, questionId: "src", question: "SRC belgen (Kod 95) var mı?", answer: "Var" },
      ],
    });
    expect(text).toBe(
      "Merhaba, Instagram'dan yazıyorum (@ahmet_tir). Anket cevaplarım:\n- Hangi ehliyetin var? CE\n- SRC belgen (Kod 95) var mı? Var"
    );
    const url = new URL(buildWhatsappUrl("491512345678", text));
    expect(url.searchParams.get("text")).toBe(text);
  });

  it("keeps the WhatsApp link short by trimming long questions", () => {
    const text = buildWhatsappPrefill({
      prefill: null,
      username: null,
      answers: [
        {
          step: 0,
          questionId: "yas45",
          question:
            "45 yaşın üstünde misin? (Bazı vize yollarında 45 yaş üstü için ek maaş şartı olduğu için soruyoruz.)",
          answer: "Hayır",
        },
        {
          step: 1,
          questionId: "long",
          question: "x".repeat(100),
          answer: "Evet",
        },
      ],
    });
    expect(text.split("\n")).toEqual([
      "Hi! I'm from Instagram.",
      "- 45 yaşın üstünde misin? Hayır",
      `- ${"x".repeat(59)}… Evet`,
    ]);
  });
});

describe("presets", () => {
  it("only ships presets the API would accept", () => {
    for (const preset of SURVEY_PRESETS) {
      expect(surveyQuestionsSchema.safeParse(preset.surveyQuestions).success).toBe(true);
      expect(preset.openingDmButtonLabel.length).toBeLessThanOrEqual(64);
      expect(preset.surveyWhatsappButtonLabel.length).toBeLessThanOrEqual(20);
      expect(
        checkSurveyConfig({
          surveyEnabled: true,
          openingDmEnabled: true,
          surveyQuestions: preset.surveyQuestions.map((q) => ({
            options: q.options.map((o) => ({ disqualify: o.disqualify ?? false })),
          })),
          surveyDisqualifyMessage: preset.surveyDisqualifyMessage,
        })
      ).toBeNull();
    }
  });

  it("never ends the truck driver survey on age or family answers", () => {
    const preset = SURVEY_PRESETS.find((p) => p.id === "de-truck-drivers-tr")!;
    for (const id of ["yas45", "aile"]) {
      const question = preset.surveyQuestions.find((q) => q.id === id)!;
      expect(question.options.some((o) => o.disqualify), id).toBe(false);
    }
  });
});
