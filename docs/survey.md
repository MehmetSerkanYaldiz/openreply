# In-DM survey

A campaign can ask a few questions before it sends the link. People answer by
tapping buttons in the DM; the link DM follows the last answer. Typical use:
pre-qualifying leads (which licence, how much experience, which language
level) so the team only talks to people who fit, with the answers in hand.

## The flow

1. Someone comments a keyword (or DMs it, with the DM trigger on).
2. **Comment:** they get the opening DM with its button. Tapping it opens the
   conversation and starts the survey.
   **DM keyword:** the conversation is already open, so the survey starts at
   once, after the optional intro message.
3. Each question arrives as its own message with up to 3 answer buttons.
   Typing an answer also works: its number (`2`) or the answer itself (`ce`,
   `Henüz yok`), ignoring case, accents and punctuation. Any other text is
   handled like a normal DM.
4. An answer marked **ends the survey** stops the run and sends the
   disqualify message instead of the link. `{link}` in that message inserts
   the campaign's tracked link, if you still want to send them something.
5. After the last answer they get the campaign's link DM. With a WhatsApp
   number set, it carries one more button that opens WhatsApp with the
   answers typed out, starting with the first line you set:

   ```
   Merhaba, Instagram'dan yazıyorum (@ahmet_tir). Anket cevaplarım:
   - Hangi ehliyetin var? CE
   - SRC belgen (Kod 95) var mı? Var
   ```

   The follow-up message, if on, is scheduled from this point.

Repeat taps behave predictably: tapping the opening DM again mid-survey asks
the waiting question again; after finishing, it sends the final DM again;
after a run ended early, it starts over from the first question. Buttons on
older questions do nothing once answered.

## Set it up

In the campaign editor, under **They will get**, switch on **a short survey
first**. This also switches on the opening DM, which the survey needs (see
limits). Add questions and answers, or load a preset and edit it, then set
the WhatsApp number if you want the handoff.

The **Germany truck drivers (Turkish)** preset fills six questions (licence,
SRC/Code 95, years of experience, German level, over 45, family plans), the
opening DM, the disqualify message, and the WhatsApp texts. It never ends the
survey on age or family answers: those only help pick the right legal route
and plan family reunion. Screening on them would be age or family-status
discrimination under Germany's AGG.

## Responses

The campaign page has a **Responses** tab listing each person's answers and
status (in progress, completed, ended early), newest first, with a CSV
download. Each answer keeps the question text as it was when answered, so
editing the questions later does not rewrite past answers. Responses are
deleted with their campaign.

Answers are personal data stored in your database. Ask only what you need,
and mention the survey in your privacy notice.

## Limits

- Instagram allows one private reply per comment, and answers need an open
  conversation, so comment-triggered surveys start from the opening DM's
  button. Saving a survey without an opening DM is refused.
- Up to 10 questions, up to 3 answers each (Instagram's button template
  limit), 20 characters per answer and 640 per question.
- Questions go out inside Instagram's 24-hour messaging window. A typed answer
  is only matched within 24 hours of the last answer.
- If Meta rejects the button template, the question is sent as text with
  numbered answers, and typed answers keep the survey going.

## Implementation notes

- Columns on `Automation`: `surveyEnabled`, `surveyIntroMessage`,
  `surveyQuestions` (JSON, validated by `lib/survey/schema.ts`),
  `surveyDisqualifyMessage`, `surveyWhatsappNumber` (digits only),
  `surveyWhatsappButtonLabel`, `surveyWhatsappPrefill`.
- One `SurveyResponse` row per campaign and respondent (Instagram-scoped id).
- Answer buttons carry the postback payload `survey:<campaignId>:<step>:<option>`.
  The worker records an answer with a conditional update on `currentStep`, so
  a duplicated webhook or a stale tap changes nothing. If sending the next
  message is refused, the answer is put back so a retry asks again.
- Works with both Meta and Zernio connections (postback buttons on both).
- No new webhook fields: answer taps arrive on the same events as the opening
  DM's button, and typed answers on `messages`, which the DM trigger already
  needs (see [setup](setup.md)). Run `npm run db:migrate` after updating.
