// Operation log page: every mutating file operation and every
// validation run the backend recorded, newest first. Stored server-side
// in the artifact's database (op_log table).

import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { errText, fmtDateTime } from "./lib";
import { useLanguage, type StringKey } from "./i18n";
import { MacIcons } from "./icons";

const OP_LABEL: Record<string, { key: StringKey; icon: ReactNode }> = {
  create: { key: "opCreate", icon: MacIcons.newFolder },
  save: { key: "opSave", icon: MacIcons.save },
  rename: { key: "opRename", icon: MacIcons.pencil },
  move: { key: "opMove", icon: MacIcons.move },
  copy: { key: "opCopy", icon: MacIcons.copy },
  delete: { key: "opDelete", icon: MacIcons.trash },
  purge: { key: "opPurge", icon: MacIcons.flame },
  restore: { key: "opRestore", icon: MacIcons.undo },
  upload: { key: "opUpload", icon: MacIcons.upload },
  validate: { key: "opValidate", icon: MacIcons.checkmarkBig },
};

export function LogPanel({ onClose }: { onClose: () => void }) {
  const { lang, t } = useLanguage();
  const queryClient = useQueryClient();
  const [confirmClear, setConfirmClear] = useState(false);
  const [error, setError] = useState("");

  const logQuery = useQuery({
    queryKey: ["log"],
    queryFn: () => api.listLog({ limit: 200 }),
  });

  const clearMutation = useMutation({
    mutationFn: () => api.clearLog({}),
    onSuccess: () => {
      setConfirmClear(false);
      void queryClient.invalidateQueries({ queryKey: ["log"] });
    },
    onError: (e) => setError(errText(e)),
  });

  const rows = logQuery.data?.rows ?? [];

  return (
    <div className="overlay fullpage">
      <div className="page">
        <div className="page-head">
          <h3>{t("opLogTitle")}</h3>
          <p>{t("opLogSubtitle")}</p>
        </div>
        <div className="page-body">
          {logQuery.isPending && <div className="empty">{t("loading")}</div>}
          {logQuery.isError && (
            <div className="empty">{t("loadFailed", { msg: errText(logQuery.error) })}</div>
          )}
          {logQuery.data && rows.length === 0 && (
            <div className="empty">{t("noRecords")}</div>
          )}
          <div className="log-list">
            {rows.map((row) => {
              const meta = OP_LABEL[row.op] ?? { key: null as StringKey | null, icon: MacIcons.dot };
              return (
                <div key={row.id} className={`log-row${row.ok ? "" : " failed"}`}>
                  <span className="log-ic">{meta.icon}</span>
                  <div className="log-main">
                    <div className="log-top">
                      <span className="log-op">
                        {meta.key ? t(meta.key) : row.op}
                        {row.ok ? "" : t("failedSuffix")}
                      </span>
                      <span className="log-time">{fmtDateTime(row.created_at, lang)}</span>
                    </div>
                    <div className="log-path">{row.path}</div>
                    {row.detail && <div className="log-detail">{row.detail}</div>}
                  </div>
                </div>
              );
            })}
          </div>
          {error && <p style={{ color: "var(--danger)", fontSize: 14 }}>{error}</p>}
        </div>
        <div className="page-foot">
          {rows.length > 0 &&
            (confirmClear ? (
              <>
                <button
                  type="button"
                  className="btn-danger"
                  disabled={clearMutation.isPending}
                  onClick={() => clearMutation.mutate()}
                >
                  {t("confirmClear")}
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => setConfirmClear(false)}
                >
                  {t("cancel")}
                </button>
              </>
            ) : (
              <button type="button" className="btn-ghost" onClick={() => setConfirmClear(true)}>
                {t("clearLog")}
              </button>
            ))}
          <button type="button" className="btn-ghost" onClick={onClose}>
            {t("close")}
          </button>
        </div>
      </div>
    </div>
  );
}
