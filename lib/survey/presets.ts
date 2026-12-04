import type { SurveyQuestionInput } from "./schema";

/**
 * Ready-made surveys the campaign editor can load. Each fills the survey and
 * the opening DM; the campaign's link DM is filled only when it is still empty,
 * so a message someone already wrote is never overwritten.
 *
 * Message copy is the campaign's own content, in the language its audience
 * reads, so it is deliberately not part of the interface translations.
 */
export interface SurveyPreset {
  id: string;
  /** Interface label (English source string, translated in the editor). */
  name: "Germany truck drivers (Turkish)";
  openingDmMessage: string;
  openingDmButtonLabel: string;
  dmMessage: string;
  surveyIntroMessage: string;
  surveyQuestions: SurveyQuestionInput[];
  surveyDisqualifyMessage: string;
  surveyWhatsappButtonLabel: string;
  surveyWhatsappPrefill: string;
}

export const SURVEY_PRESETS: SurveyPreset[] = [
  {
    id: "de-truck-drivers-tr",
    name: "Germany truck drivers (Turkish)",
    openingDmMessage:
      "Merhaba {username}! Almanya'da TIR şoförü olarak çalışmaya uygun olup olmadığını öğrenmek için 6 kısa soru soracağız. Butonlara dokunarak 1 dakikada bitirirsin.",
    openingDmButtonLabel: "Başla",
    dmMessage:
      "Teşekkürler {username}, cevapların bize ulaştı. Ekibimiz durumuna uygun yolu değerlendirip sana dönecek. Aşağıdaki butonla WhatsApp'tan yazarsan cevapların mesajda hazır olur.",
    surveyIntroMessage:
      "Merhaba {username}! Almanya'da TIR şoförü olarak çalışmaya uygun olup olmadığını öğrenmek için 6 kısa soru soracağız. Butonlara dokunarak cevaplayabilirsin.",
    surveyQuestions: [
      {
        id: "ehliyet",
        text: "Hangi ehliyetin var?",
        options: [
          { label: "C" },
          { label: "CE" },
          { label: "Henüz yok", disqualify: true },
        ],
      },
      {
        id: "src",
        text: "SRC belgen (Kod 95) var mı?",
        options: [{ label: "Var" }, { label: "Yok" }, { label: "Bilmiyorum" }],
      },
      {
        id: "deneyim",
        text: "Kaç yıldır profesyonel şoförsün?",
        options: [
          { label: "2 yıldan az" },
          { label: "2-5 yıl" },
          { label: "5 yıldan fazla" },
        ],
      },
      {
        id: "almanca",
        text: "Almancan hangi seviyede?",
        options: [
          { label: "Hiç yok" },
          { label: "A1-A2" },
          { label: "B1 ve üstü" },
        ],
      },
      {
        // Asked to pick the right legal route, never to turn anyone away: some
        // routes add a salary condition for first permits from age 45.
        id: "yas45",
        text: "45 yaşın üstünde misin? (Bazı vize yollarında 45 yaş üstü için ek maaş şartı olduğu için soruyoruz.)",
        options: [{ label: "Evet" }, { label: "Hayır" }],
      },
      {
        id: "aile",
        text: "Aileni sonradan Almanya'ya getirmeyi düşünüyor musun?",
        options: [
          { label: "Evet" },
          { label: "Hayır" },
          { label: "Henüz bilmiyorum" },
        ],
      },
    ],
    surveyDisqualifyMessage:
      "Teşekkürler {username}. Bu iş için şu an C veya CE ehliyeti gerekiyor. Ehliyetini aldığında bize tekrar yaz, süreci birlikte planlayalım.",
    surveyWhatsappButtonLabel: "WhatsApp'tan yaz",
    surveyWhatsappPrefill:
      "Merhaba, Instagram'dan yazıyorum ({username}). Anket cevaplarım:",
  },
];
