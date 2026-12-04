"use client";

/**
 * Survey responses for one campaign: a table of who answered what, newest
 * first, with a CSV download for the team's own tracker or CRM.
 */

import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n/provider";
import {
  surveyResponsesCsv,
  type SurveyAnswer,
  type SurveyResponseRow,
} from "@/lib/survey/survey";

interface ResponseRow extends SurveyResponseRow {
  id: string;
  answers: SurveyAnswer[];
}

export default function SurveyResponses({ campaignId }: { campaignId: string }) {
  const { t, locale } = useI18n();
  const [rows, setRows] = useState<ResponseRow[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/automations/survey-responses?id=${encodeURIComponent(campaignId)}`, {
      cache: "no-store",
    })
      .then((r) => r.json())
      .then((payload) => {
        if (cancelled) return;
        if (!payload.success) return setFailed(true);
        setRows(payload.data as ResponseRow[]);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [campaignId]);

  const statusLabel = (status: ResponseRow["status"]) =>
    status === "COMPLETED"
      ? t("Completed")
      : status === "DISQUALIFIED"
        ? t("Ended early")
        : t("In progress");

  function download() {
    if (!rows) return;
    const csv = surveyResponsesCsv(
      rows,
      { started: t("Started"), updated: t("Updated"), user: t("Instagram user"), status: t("Status") },
      statusLabel
    );
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `survey-responses-${campaignId}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  if (failed) {
    return <p className="text-sm text-error">{t("Could not load the responses.")}</p>;
  }
  if (!rows) {
    return <div className="panel h-32 rounded" />;
  }
  if (rows.length === 0) {
    return <p className="text-sm text-muted">{t("No responses yet.")}</p>;
  }

  const dateFormat = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted">
          {t("{count} responses", { count: rows.length })}
        </p>
        <button
          type="button"
          onClick={download}
          className="rounded border border-border px-3 py-1.5 text-sm text-muted hover:text-foreground"
        >
          {t("Download CSV")}
        </button>
      </div>
      <div className="panel overflow-x-auto rounded">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border text-xs text-muted">
            <tr>
              <th className="px-3 py-2 font-medium">{t("Updated")}</th>
              <th className="px-3 py-2 font-medium">{t("Instagram user")}</th>
              <th className="px-3 py-2 font-medium">{t("Status")}</th>
              <th className="px-3 py-2 font-medium">{t("Answers")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-border last:border-0 align-top">
                <td className="whitespace-nowrap px-3 py-2 text-muted">
                  {dateFormat.format(new Date(row.updatedAt))}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-foreground">
                  {row.respondentName ? `@${row.respondentName}` : "—"}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-foreground">
                  {statusLabel(row.status)}
                </td>
                <td className="px-3 py-2">
                  <ul className="space-y-0.5">
                    {[...row.answers]
                      .sort((a, b) => a.step - b.step)
                      .map((answer) => (
                        <li key={answer.step} className="text-foreground">
                          <span className="text-muted">{answer.question}</span>{" "}
                          {answer.answer}
                        </li>
                      ))}
                  </ul>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
